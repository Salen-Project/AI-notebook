import { Editor, TLShapeId, createShapeId, toRichText } from 'tldraw';

// ============================================================================
// BLOCK SYSTEM - Parse user drawings into blocks with bounds and values
// ============================================================================

export interface ContentBlock {
    id: string;
    shapeIds: TLShapeId[];
    bounds: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
        width: number;
        height: number;
    };
    // The text/value content of this block (for AI context)
    value: string;
    // Row index (blocks are grouped by vertical position)
    row: number;
}

// Gap threshold to determine if shapes belong to the same block (horizontal)
const HORIZONTAL_GAP_THRESHOLD = 50;
// Gap threshold to determine if shapes belong to the same row (vertical)
const VERTICAL_GAP_THRESHOLD = 30;

/**
 * Parse all shapes on the whiteboard into content blocks.
 * Each block represents a logical unit (like "3x = 5" written on one line).
 * Blocks are identified by:
 * 1. Grouping shapes that are close horizontally into the same block
 * 2. Grouping blocks that are on the same vertical level into rows
 */
export function parseContentBlocks(editor: Editor): ContentBlock[] {
    const shapeIds = Array.from(editor.getCurrentPageShapeIds());
    if (shapeIds.length === 0) return [];

    // Get all shapes with their bounds
    const shapesWithBounds: { id: TLShapeId; bounds: { x: number; y: number; width: number; height: number }; shape: any }[] = [];
    
    for (const shapeId of shapeIds) {
        const shape = editor.getShape(shapeId);
        const bounds = editor.getShapePageBounds(shapeId);
        if (bounds && shape) {
            shapesWithBounds.push({
                id: shapeId,
                bounds: {
                    x: bounds.x,
                    y: bounds.y,
                    width: bounds.width,
                    height: bounds.height,
                },
                shape,
            });
        }
    }

    if (shapesWithBounds.length === 0) return [];

    // Sort shapes by Y position first, then X position
    shapesWithBounds.sort((a, b) => {
        const yDiff = a.bounds.y - b.bounds.y;
        if (Math.abs(yDiff) > VERTICAL_GAP_THRESHOLD) return yDiff;
        return a.bounds.x - b.bounds.x;
    });

    // Group shapes into rows based on vertical position
    const rows: typeof shapesWithBounds[] = [];
    let currentRow: typeof shapesWithBounds = [];
    let currentRowY = shapesWithBounds[0].bounds.y;

    for (const item of shapesWithBounds) {
        const itemCenterY = item.bounds.y + item.bounds.height / 2;
        const rowCenterY = currentRowY + (currentRow[0]?.bounds.height || 0) / 2;

        if (Math.abs(itemCenterY - rowCenterY) > VERTICAL_GAP_THRESHOLD && currentRow.length > 0) {
            rows.push(currentRow);
            currentRow = [item];
            currentRowY = item.bounds.y;
        } else {
            currentRow.push(item);
        }
    }
    if (currentRow.length > 0) {
        rows.push(currentRow);
    }

    // Within each row, group shapes into blocks based on horizontal proximity
    const blocks: ContentBlock[] = [];
    let blockIndex = 0;

    rows.forEach((row, rowIndex) => {
        // Sort row by X position
        row.sort((a, b) => a.bounds.x - b.bounds.x);

        let currentBlock: typeof shapesWithBounds = [];
        
        for (const item of row) {
            if (currentBlock.length === 0) {
                currentBlock.push(item);
            } else {
                const lastItem = currentBlock[currentBlock.length - 1];
                const lastItemRight = lastItem.bounds.x + lastItem.bounds.width;
                const gap = item.bounds.x - lastItemRight;

                if (gap > HORIZONTAL_GAP_THRESHOLD) {
                    // Create block from current group
                    blocks.push(createBlockFromShapes(currentBlock, blockIndex++, rowIndex, editor));
                    currentBlock = [item];
                } else {
                    currentBlock.push(item);
                }
            }
        }

        if (currentBlock.length > 0) {
            blocks.push(createBlockFromShapes(currentBlock, blockIndex++, rowIndex, editor));
        }
    });

    return blocks;
}

/**
 * Create a ContentBlock from a group of shapes
 */
function createBlockFromShapes(
    shapes: { id: TLShapeId; bounds: { x: number; y: number; width: number; height: number }; shape: any }[],
    index: number,
    row: number,
    editor: Editor
): ContentBlock {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const shapeIds: TLShapeId[] = [];
    const textParts: string[] = [];

    for (const item of shapes) {
        minX = Math.min(minX, item.bounds.x);
        minY = Math.min(minY, item.bounds.y);
        maxX = Math.max(maxX, item.bounds.x + item.bounds.width);
        maxY = Math.max(maxY, item.bounds.y + item.bounds.height);
        shapeIds.push(item.id);

        // Extract text content if it's a text shape
        if (item.shape.type === 'text' && item.shape.props?.text) {
            textParts.push(item.shape.props.text);
        }
    }

    return {
        id: `block-${index}`,
        shapeIds,
        bounds: {
            minX,
            minY,
            maxX,
            maxY,
            width: maxX - minX,
            height: maxY - minY,
        },
        value: textParts.join(' ') || `[Drawing block ${index + 1}]`,
        row,
    };
}

/**
 * Get the last block (most recently written content based on position)
 */
export function getLastBlock(blocks: ContentBlock[]): ContentBlock | null {
    if (blocks.length === 0) return null;
    
    // Find the block with the highest row number, and within that row, the rightmost block
    return blocks.reduce((last, current) => {
        if (current.row > last.row) return current;
        if (current.row === last.row && current.bounds.maxX > last.bounds.maxX) return current;
        return last;
    });
}

/**
 * Calculate where AI should write text:
 * - For hints/explanations: BELOW the last block, left-aligned to it
 * - For formulas/solutions: To the RIGHT of the last block, same Y position
 */
export function getAIWritePosition(
    blocks: ContentBlock[],
    placement: 'below' | 'right',
    padding: number = 20
): { x: number; y: number; fontSize: number } {
    const lastBlock = getLastBlock(blocks);
    
    if (!lastBlock) {
        return { x: 100, y: 100, fontSize: 20 };
    }

    // Font size matches the height of the block (so AI text looks similar to user's)
    const fontSize = Math.min(Math.max(lastBlock.bounds.height, 16), 48);

    if (placement === 'right') {
        return {
            x: lastBlock.bounds.maxX + padding,
            y: lastBlock.bounds.minY,
            fontSize,
        };
    } else {
        // Below placement - left aligned to the block
        return {
            x: lastBlock.bounds.minX,
            y: lastBlock.bounds.maxY + padding,
            fontSize,
        };
    }
}

// ============================================================================
// WHITEBOARD CAPTURE - Capture blocks as images for AI
// ============================================================================

/**
 * Capture the whiteboard content. Instead of screenshotting everything,
 * we capture each block separately and send block info to AI.
 */
export async function captureWhiteboard(editor: Editor): Promise<Blob | null> {
    try {
        const shapeIds = Array.from(editor.getCurrentPageShapeIds());
        console.log('Capturing whiteboard. Shapes found:', shapeIds.length);

        if (shapeIds.length === 0) {
            console.warn('No shapes found on the whiteboard.');
            return null;
        }

        // Use the correct tldraw v4 API: getSvgString
        const svgResult = await editor.getSvgString(shapeIds, {
            scale: 1,
            background: true,
            padding: 10,
        });

        if (!svgResult?.svg) {
            console.error('Failed to generate SVG from shapes.');
            return null;
        }

        // Convert SVG string to Blob
        const svgBlob = new Blob([svgResult.svg], { type: 'image/svg+xml' });
        
        // Convert SVG to PNG using canvas
        const img = new Image();
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        
        return new Promise((resolve) => {
            img.onload = () => {
                canvas.width = img.width;
                canvas.height = img.height;
                if (ctx) {
                    ctx.fillStyle = 'white';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0);
                    canvas.toBlob((blob) => {
                        resolve(blob);
                    }, 'image/png');
                } else {
                    resolve(null);
                }
            };
            img.onerror = () => {
                console.error('Failed to load SVG as image');
                resolve(null);
            };
            img.src = URL.createObjectURL(svgBlob);
        });
    } catch (error) {
        console.error('Error capturing whiteboard:', error);
        return null;
    }
}

/**
 * Get block information as text for AI context
 */
export function getBlocksContext(blocks: ContentBlock[]): string {
    if (blocks.length === 0) return "The whiteboard is empty.";

    const lines: string[] = ["Content on whiteboard (organized by blocks):"];
    
    let currentRow = -1;
    for (const block of blocks) {
        if (block.row !== currentRow) {
            currentRow = block.row;
            lines.push(`\nRow ${currentRow + 1}:`);
        }
        lines.push(`  Block "${block.value}" at position (${Math.round(block.bounds.minX)}, ${Math.round(block.bounds.minY)}), size: ${Math.round(block.bounds.width)}x${Math.round(block.bounds.height)}`);
    }

    return lines.join('\n');
}

// ============================================================================
// AI COMMUNICATION
// ============================================================================

export async function askAiTutor(
    blob: Blob | null, 
    userQuery: string,
    blocksContext: string
) {
    const formData = new FormData();
    if (blob) {
        formData.append('image', blob);
    }
    formData.append('query', userQuery);
    formData.append('blocksContext', blocksContext);

    const response = await fetch('/api/tutor', {
        method: 'POST',
        body: formData,
    });

    if (!response.ok) {
        const errorText = await response.text();
        console.error('API Error:', errorText);
        throw new Error('Failed to get response from AI Tutor');
    }

    return response.json();
}

// ============================================================================
// AI ACTIONS - Execute drawing on whiteboard
// ============================================================================

export interface AiAction {
    type: 'write_text' | 'draw_arrow' | 'draw_shape';
    text?: string;
    placement?: 'below' | 'right';
    color?: string;
    // For arrows/shapes
    from?: { x: number; y: number };
    to?: { x: number; y: number };
    shape?: 'arrow' | 'rectangle' | 'circle';
}

/**
 * Map tldraw text sizes to approximate pixel heights
 */
function getFontSizeKey(pixelHeight: number): 's' | 'm' | 'l' | 'xl' {
    if (pixelHeight <= 20) return 's';
    if (pixelHeight <= 32) return 'm';
    if (pixelHeight <= 48) return 'l';
    return 'xl';
}

/**
 * Execute AI actions on the whiteboard.
 * This creates shapes exactly like the user would (pressing T for text, etc.)
 */
export function executeAiActions(
    editor: Editor,
    actions: AiAction[],
    blocks: ContentBlock[]
) {
    if (!actions || actions.length === 0) {
        console.log('No actions to execute');
        return;
    }

    console.log('Executing AI actions:', actions);

    // Use a batch to group all shape creations
    editor.run(() => {
        for (const action of actions) {
            if (action.type === 'write_text' && action.text) {
                // Get position based on placement preference
                const placement = action.placement || 'below';
                const position = getAIWritePosition(blocks, placement);

                // Create a text shape (like pressing T and typing)
                const shapeId = createShapeId();

                console.log(`Creating text "${action.text}" at (${position.x}, ${position.y}) with fontSize key: ${getFontSizeKey(position.fontSize)}`);

                editor.createShape({
                    id: shapeId,
                    type: 'text',
                    x: position.x,
                    y: position.y,
                    props: {
                        richText: toRichText(action.text),
                        color: action.color || 'blue',
                        size: getFontSizeKey(position.fontSize),
                        font: 'draw',
                    },
                });

                // Update blocks array with the new shape so subsequent actions position correctly
                const newBounds = editor.getShapePageBounds(shapeId);
                if (newBounds) {
                    blocks.push({
                        id: `ai-block-${blocks.length}`,
                        shapeIds: [shapeId],
                        bounds: {
                            minX: newBounds.x,
                            minY: newBounds.y,
                            maxX: newBounds.x + newBounds.width,
                            maxY: newBounds.y + newBounds.height,
                            width: newBounds.width,
                            height: newBounds.height,
                        },
                        value: action.text,
                        row: blocks.length > 0 ? getLastBlock(blocks)!.row + 1 : 0,
                    });
                }
            } else if (action.type === 'draw_arrow' && action.from && action.to) {
                const shapeId = createShapeId();

                // tldraw v4 uses terminal: 'point' for arrow endpoints
                editor.createShape({
                    id: shapeId,
                    type: 'arrow',
                    x: action.from.x,
                    y: action.from.y,
                    props: {
                        start: { x: 0, y: 0, type: 'point' },
                        end: {
                            x: action.to.x - action.from.x,
                            y: action.to.y - action.from.y,
                            type: 'point'
                        },
                        color: action.color || 'blue',
                    },
                });
            } else if (action.type === 'draw_shape' && action.shape && action.from && action.to) {
                const shapeId = createShapeId();

                if (action.shape === 'rectangle') {
                    editor.createShape({
                        id: shapeId,
                        type: 'geo',
                        x: action.from.x,
                        y: action.from.y,
                        props: {
                            geo: 'rectangle',
                            w: action.to.x - action.from.x,
                            h: action.to.y - action.from.y,
                            color: action.color || 'blue',
                        },
                    });
                } else if (action.shape === 'circle') {
                    const radius = Math.sqrt(
                        Math.pow(action.to.x - action.from.x, 2) +
                        Math.pow(action.to.y - action.from.y, 2)
                    );
                    editor.createShape({
                        id: shapeId,
                        type: 'geo',
                        x: action.from.x - radius,
                        y: action.from.y - radius,
                        props: {
                            geo: 'ellipse',
                            w: radius * 2,
                            h: radius * 2,
                            color: action.color || 'blue',
                        },
                    });
                }
            }
        }
    });
}

// Legacy exports for backward compatibility
export function getAIResponsePosition(editor: Editor, isFormula: boolean = false): { x: number; y: number } {
    const blocks = parseContentBlocks(editor);
    const placement = isFormula ? 'right' : 'below';
    const pos = getAIWritePosition(blocks, placement);
    return { x: pos.x, y: pos.y };
}
