import { NextResponse } from 'next/server';

export async function POST() {
  const apiKey = process.env.NEXT_PUBLIC_ASSEMBLY_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: 'AssemblyAI API key not configured' },
      { status: 500 }
    );
  }

  try {
    // Get temporary token from AssemblyAI v3 streaming API (GET request)
    const tokenUrl = new URL('https://streaming.assemblyai.com/v3/token');
    tokenUrl.searchParams.set('expires_in_seconds', '600'); // Max 600 seconds

    const response = await fetch(tokenUrl.toString(), {
      method: 'GET',
      headers: {
        'Authorization': apiKey,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[Assembly Token] Error:', response.status, errorText);
      return NextResponse.json(
        { error: `Failed to get token: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json({ token: data.token });
  } catch (error) {
    console.error('[Assembly Token] Error:', error);
    return NextResponse.json(
      { error: 'Failed to get AssemblyAI token' },
      { status: 500 }
    );
  }
}
