'use client';

import dynamic from 'next/dynamic';

const ReaderLayoutNoSSR = dynamic(() => import('./reader-layout'), {
  ssr: false,
  loading: () => <div role="status" className="flex h-screen items-center justify-center bg-card text-foreground animate-pulse">正在打开书籍…</div>
});

export default function ReaderWrapper({
  document,
  initialSections,
  currentUser,
}: {
  document: {
    id: string;
    title: string;
    fileType: string;
    language?: string | null;
  };
  initialSections?: unknown[];
  currentUser: {
    workspaceId?: string | null;
    id: string;
    email: string;
  };
}) {
  return (
    <ReaderLayoutNoSSR
      key={JSON.stringify([currentUser.workspaceId, currentUser.id, document.id])}
      document={document}
      initialSections={initialSections}
      currentUser={currentUser}
    />
  );
}
