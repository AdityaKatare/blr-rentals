import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PageHeadline, PageShell } from '@/components/layout/page';
import { AUTHOR, RELEASE_URL, REPO_URL, SITE_URL } from '@/constants/site';

const TITLE = 'How I built BLR Flat Hunt: one search over Bangalore’s rental portals';
const DESCRIPTION =
  'Why BLR Flat Hunt needs no sign-up, how its Chrome extension shows the same flat on the other portal, and how it spots one flat listed twice.';
const PUBLISHED = '2026-11-02';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: '/how-it-works' },
  authors: [{ name: AUTHOR.name, url: AUTHOR.url }],
  openGraph: {
    type: 'article',
    title: TITLE,
    description: DESCRIPTION,
    url: '/how-it-works',
    publishedTime: PUBLISHED,
    authors: [AUTHOR.url],
  },
};

const articleJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: TITLE,
  description: DESCRIPTION,
  datePublished: PUBLISHED,
  mainEntityOfPage: `${SITE_URL}/how-it-works`,
  author: {
    '@type': 'Person',
    name: AUTHOR.name,
    url: AUTHOR.url,
    jobTitle: 'Software Engineer',
    worksFor: { '@type': 'Organization', name: 'SuretyNow' },
    sameAs: AUTHOR.sameAs,
  },
};

const WEIGHTS: Array<[string, string]> = [
  ['Distance apart', '25%'],
  ['Apartment-complex name similarity', '20%'],
  ['Rent within ~10%', '15%'],
  ['Carpet area within ~15%', '15%'],
  ['Same floor', '8%'],
  ['Same total floors in the building', '5%'],
  ['Bathrooms, furnishing, deposit', '4% each'],
];

function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-12 mb-4 font-display text-[24px] leading-tight sm:text-[28px]">{children}</h2>;
}

function P({ children }: { children: ReactNode }) {
  return <p className="my-4">{children}</p>;
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="underline underline-offset-2 hover:text-warn">
      {children}
    </a>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <code className="bg-shade px-1 font-mono text-[14px]">{children}</code>;
}

function List({ ordered, children }: { ordered?: boolean; children: ReactNode }) {
  const className = `my-4 flex flex-col gap-2 pl-6 ${ordered ? 'list-decimal' : 'list-disc'}`;
  return ordered ? <ol className={className}>{children}</ol> : <ul className={className}>{children}</ul>;
}

export default function HowItWorksPage() {
  return (
    <PageShell width="reading">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }} />
      <article>
        <PageHeadline title={TITLE}>
          <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
            By{' '}
            <a href={AUTHOR.url} rel="author" className="text-ink underline underline-offset-2 hover:text-warn">
              {AUTHOR.name}
            </a>{' '}
            · <time dateTime={PUBLISHED}>2 November 2026</time>
          </p>
        </PageHeadline>

        <div className="max-w-[68ch] py-6 text-[16px] leading-[1.7] text-second">
          <P>
            Hunting for a flat in Bangalore means NoBroker in one tab, MagicBricks in another, the same 2BHK at two
            different rents, and sign-up walls everywhere.
          </P>
          <P>
            <A href="/">BLR Flat Hunt</A> is one search over both portals. Duplicates are merged, every listing shows the
            nearest metro, and results sort by what it really costs to move in.
          </P>

          <H2>No sign-up</H2>
          <List>
            <li>
              <strong className="text-ink">Your search lives in the URL.</strong> Copy the link to share it.
            </li>
            <li>
              <strong className="text-ink">Your shortlist lives in your browser.</strong> No email, no password, no OTP.
            </li>
            <li>
              <strong className="text-ink">No contact details are stored.</strong> When a flat is worth a call, you contact
              the owner or broker on the original portal.
            </li>
          </List>

          <H2>The Chrome extension</H2>
          <P>Open any flat on NoBroker or MagicBricks and a small card shows:</P>
          <List>
            <li>
              <strong className="text-ink">the same flat on the other portal</strong>, and whether it’s cheaper there
            </li>
            <li>the nearest metro station and how far it is</li>
            <li>the real move-in cost: rent, deposit, maintenance and any brokerage</li>
            <li>whether the rent has dropped recently</li>
            <li>every other unit we’ve seen in the same building</li>
          </List>
          <P>
            It only sends the portal name and listing ID, needs no special permissions, and doesn’t read anything else on
            the page.
          </P>
          <P>It isn’t on the Chrome Web Store yet. To install it:</P>
          <List ordered>
            <li>
              Download <Code>blr-flat-hunt-extension.zip</Code> from the <A href={RELEASE_URL}>latest release</A> and
              unzip it.
            </li>
            <li>
              Open <Code>chrome://extensions</Code> and turn on <strong className="text-ink">Developer mode</strong>.
            </li>
            <li>
              Click <strong className="text-ink">Load unpacked</strong> and pick the unzipped folder.
            </li>
          </List>

          <H2>Spotting the same flat twice</H2>
          <P>
            The portals don’t share IDs and addresses are free text, so matching works in two steps. First, each listing
            is only compared with listings within <strong className="text-ink">250 metres</strong> or with a similar
            apartment-complex name. Then each pair is scored from 0 to 1:
          </P>
          <table className="my-5 w-full border-collapse text-[14px]">
            <thead>
              <tr className="border-b-2 border-ink text-left font-mono text-[11px] uppercase tracking-[0.08em] text-ink">
                <th className="py-2 pr-4 font-normal">Signal</th>
                <th className="py-2 font-normal">Weight</th>
              </tr>
            </thead>
            <tbody>
              {WEIGHTS.map(([signal, weight]) => (
                <tr key={signal} className="border-b border-hair">
                  <td className="py-2 pr-4">{signal}</td>
                  <td className="py-2 tabular-nums">{weight}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <List>
            <li>
              <strong className="text-ink">A missing field scores half</strong>, so half-filled listings can still match.
            </li>
            <li>
              <strong className="text-ink">Different floors halve the score</strong>, so look-alike flats in a big complex
              stay separate.
            </li>
          </List>
          <P>
            Pairs above <strong className="text-ink">0.75</strong> become one home, shown once with “also listed on…” and
            each portal’s price.
          </P>

          <H2>What’s next</H2>
          <P>
            More portals and a fresher index. Meanwhile, <A href="/">try BLR Flat Hunt</A> or read the code on{' '}
            <A href={REPO_URL}>GitHub</A>.
          </P>

          <p className="mt-10 border-t border-hair pt-4 text-[14px] italic">
            {AUTHOR.name} is a software engineer at SuretyNow (YC W24) in Bangalore. More work on{' '}
            <A href={AUTHOR.url}>GitHub</A> and <A href={AUTHOR.linkedin}>LinkedIn</A>.
          </p>
        </div>
      </article>
    </PageShell>
  );
}
