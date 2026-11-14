import { ExtensionDownload } from './extension-download';

export const EXTENSION_SECTION_ID = 'extension';

export function ExtensionSection() {
  return (
    <section
      id={EXTENSION_SECTION_ID}
      aria-labelledby="extension-heading"
      className="rise mt-12 grid scroll-mt-6 items-center gap-8 border-t-2 border-ink pt-8 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12 lg:pt-10"
    >
      <div className="flex flex-col gap-4">
        <p className="label">Chrome extension</p>
        <h2 id="extension-heading" className="max-w-lg font-display text-[32px] leading-[1.04] sm:text-[40px]">
          Already have a rental site open in twelve tabs?
        </h2>
        <p className="max-w-lg text-[15px] leading-relaxed text-second">
          Keep them. Open any flat on the big rental portals and a small card shows up in the corner: the same flat on the
          other site and what it costs there, the nearest metro, the real move-in cost, and whether the rent just dropped.
        </p>
        <ExtensionDownload />
      </div>
      <PortalPreview />
    </section>
  );
}

function PortalPreview() {
  return (
    <div aria-hidden="true" className="relative h-[300px] overflow-hidden border border-ink bg-sheet select-none sm:h-[320px]">
      <div className="flex h-7 items-center gap-1.5 border-b border-hair bg-shade px-3">
        <span className="size-2 rounded-full bg-rule" />
        <span className="size-2 rounded-full bg-rule" />
        <span className="size-2 rounded-full bg-rule" />
        <span className="ml-2 truncate font-mono text-[11px] text-muted">
          www.a-very-big-rental-portal.in/property/2bhk-hsr-layout
        </span>
      </div>
      <div className="flex flex-col gap-2.5 p-4">
        <div className="h-24 bg-shade" />
        <div className="h-2.5 w-3/4 bg-hair" />
        <div className="h-2.5 w-1/2 bg-hair" />
        <p className="tabular mt-1 text-[17px] font-medium">₹32,000/month</p>
        <div className="flex gap-2">
          <span className="h-6 w-20 border border-hair" />
          <span className="h-6 w-24 border border-hair" />
        </div>
        <p className="font-mono text-[11px] text-rule">+ 14 photos of the same corridor</p>
      </div>
      <div className="absolute right-4 bottom-4 w-[260px] border border-ink bg-[#fffdf7] px-3.5 py-3 text-[12px] leading-[1.45] shadow-sheet">
        <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-[0.08em] text-muted uppercase">
          <span>BLR Flat Hunt</span>
          <span>×</span>
        </div>
        <p className="font-medium">
          <span className="underline underline-offset-[3px]">Also on the other tab — ₹29,500 ↗</span>{' '}
          <span className="text-good">₹2,500 less</span>
        </p>
        <p className="mt-1.5">Central Silk Board metro · 1.4 km</p>
        <p className="mt-1.5">Move-in: ₹1,92,000 with deposit</p>
        <div className="mt-2.5 flex justify-between border-t border-hair pt-2 text-muted">
          <span>sample listing</span>
          <span className="underline underline-offset-[3px]">See building →</span>
        </div>
      </div>
    </div>
  );
}
