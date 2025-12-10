'use client';

import React, { useEffect, useRef } from 'react';
import {
  Chart,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  LineController,
  BarController,
  ScatterController,
} from 'chart.js';
import { ChartJsConfig } from '@/lib/ocr-types';

// Register Chart.js components
Chart.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  LineController,
  BarController,
  ScatterController
);

interface ChartBlockProps {
  config: ChartJsConfig;
  width?: number;
  height?: number;
}

// Default chart colors
const DEFAULT_COLORS = [
  'rgba(59, 130, 246, 0.8)',   // blue
  'rgba(239, 68, 68, 0.8)',    // red
  'rgba(34, 197, 94, 0.8)',    // green
  'rgba(168, 85, 247, 0.8)',   // purple
  'rgba(249, 115, 22, 0.8)',   // orange
  'rgba(236, 72, 153, 0.8)',   // pink
];

const DEFAULT_BORDER_COLORS = [
  'rgba(59, 130, 246, 1)',
  'rgba(239, 68, 68, 1)',
  'rgba(34, 197, 94, 1)',
  'rgba(168, 85, 247, 1)',
  'rgba(249, 115, 22, 1)',
  'rgba(236, 72, 153, 1)',
];

export const ChartBlock: React.FC<ChartBlockProps> = ({
  config,
  width = 300,
  height = 200,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;

    // Destroy existing chart instance
    if (chartRef.current) {
      chartRef.current.destroy();
    }

    // Add default styling to datasets
    const styledDatasets = config.data.datasets.map((dataset, index) => ({
      ...dataset,
      backgroundColor: DEFAULT_COLORS[index % DEFAULT_COLORS.length],
      borderColor: DEFAULT_BORDER_COLORS[index % DEFAULT_BORDER_COLORS.length],
      borderWidth: 2,
      pointRadius: config.type === 'scatter' ? 5 : 3,
      pointHoverRadius: config.type === 'scatter' ? 7 : 5,
      fill: config.type === 'line' ? false : undefined,
      tension: config.type === 'line' ? 0.1 : undefined,
    }));

    // Create chart with default options
    chartRef.current = new Chart(canvasRef.current, {
      type: config.type,
      data: {
        labels: config.data.labels,
        datasets: styledDatasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: config.data.datasets.length > 1 || !!config.data.datasets[0]?.label,
            position: 'top',
            labels: {
              font: { size: 11 },
              boxWidth: 12,
            },
          },
          tooltip: {
            enabled: true,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            titleFont: { size: 11 },
            bodyFont: { size: 10 },
          },
        },
        scales: {
          x: {
            grid: {
              color: 'rgba(0, 0, 0, 0.1)',
            },
            ticks: {
              font: { size: 10 },
            },
          },
          y: {
            grid: {
              color: 'rgba(0, 0, 0, 0.1)',
            },
            ticks: {
              font: { size: 10 },
            },
          },
        },
      },
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [config]);

  return (
    <div style={{ width, height, position: 'relative' }}>
      <canvas ref={canvasRef} />
    </div>
  );
};

export default ChartBlock;
