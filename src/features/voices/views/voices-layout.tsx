import { PageHeader } from "@/components/page-header";

export function VoicesLayout({ 
  children
}: { 
  children: React.ReactNode
}) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <PageHeader title="语音" />
      {children}
    </div>
  );
}