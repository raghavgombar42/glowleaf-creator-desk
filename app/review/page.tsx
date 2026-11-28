import Link from "next/link";
import { Flag } from "lucide-react";
import { Card, Empty, ModeBadge, Page, PageHead, StatusBadge, istTime, rupees } from "@/components/ui";
import { needsReview } from "@/lib/queries";
import { db } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function Review() {
  const items = await needsReview(await db(), 100);
  return (
    <Page>
      <PageHead
        title="Needs review"
        sub="The desk never agrees to or refuses terms outside the brief, and never treats an undeliverable email as silence. Each of these also went to the Brand Manager as ESCALATION [INV-xxx]."
      />
      {items.length === 0 ? (
        <Card><Empty icon={<Flag size={22} />} title="Nothing needs your decision">Escalations appear here as they happen.</Empty></Card>
      ) : (
        <div className="grid gap-3">
          {items.map((i) => (
            <Card key={`${i.run_id}-${i.invite_id}`} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12.5px] text-ink-3">{i.invite_id}</span>
                <span className="font-medium">{i.creator_name || i.creator_id}</span>
                <StatusBadge status={i.status as never} />
                <ModeBadge mode={i.mode} />
                <span className="text-[12px] text-ink-3">{i.campaign} · {istTime(i.closed_at, true)} IST</span>
                <Link href={`/runs/${i.run_id}?i=${i.invite_id}`} className="ml-auto text-[12.5px] text-forest hover:underline">Open conversation</Link>
              </div>
              <div className="mt-2.5 text-[14px]">{i.escalation_reason}</div>
              {i.last_reply && <blockquote className="mt-2 border-l-2 border-sage pl-3 text-[13px] text-ink-2 whitespace-pre-wrap line-clamp-4">{i.last_reply}</blockquote>}
              <div className="mt-3 text-[12px] text-ink-3">Fee on the table {rupees(i.current_offer)} · standard {rupees(i.standard_fee)} · approved max {rupees(i.max_fee)} · {i.deliverables}</div>
            </Card>
          ))}
        </div>
      )}
    </Page>
  );
}
