import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireAuth } from '@/lib/auth';
import { documentService } from '@/server/documents/document.service';
import DocumentList from '@/components/documents/document-list';

export default async function DocumentsPage() {
  const user=await requireAuth();
  const documents=await documentService.listDocuments(user.workspaceId!,user.id);
  return <div className="page-shell max-w-6xl space-y-7 text-foreground">
    <header className="flex items-center justify-between gap-4 border-b border-border pb-5">
      <h1 className="text-4xl font-semibold tracking-tight">书库</h1>
      <Link href="/upload" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"><Plus aria-hidden="true" size={17}/>导入书籍</Link>
    </header>
    <DocumentList userId={user.id} initialDocuments={documents}/>
  </div>;
}
