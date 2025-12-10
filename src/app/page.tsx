'use client';

import dynamic from 'next/dynamic';

const Whiteboard = dynamic(() => import('@/components/Whiteboard'), {
  ssr: false,
  loading: () => (
    <div className="w-screen h-screen flex items-center justify-center">
      <p>Loading whiteboard...</p>
    </div>
  ),
});

export default function Home() {
  return <Whiteboard />;
}
