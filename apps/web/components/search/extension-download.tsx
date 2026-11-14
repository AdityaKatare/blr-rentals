'use client';

import { useState } from 'react';
import { buttonClass } from '@/components/ui/button';
import { EXTENSION_DOWNLOAD_URL, EXTENSION_ZIP } from '@/constants/site';

const FOLDER = EXTENSION_ZIP.replace(/\.zip$/, '');

export function ExtensionDownload() {
  const [showSteps, setShowSteps] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="hidden flex-wrap items-center gap-x-4 gap-y-2 md:flex">
        <a
          href={EXTENSION_DOWNLOAD_URL}
          download
          onClick={() => setShowSteps(true)}
          className={buttonClass('solid', 'lg')}
        >
          <DownloadIcon />
          Download for Chrome
        </a>
        <button
          type="button"
          onClick={() => setShowSteps((open) => !open)}
          aria-expanded={showSteps}
          aria-controls="extension-steps"
          className="label cursor-pointer underline underline-offset-4 hover:text-warn"
        >
          {showSteps ? 'Hide install steps' : 'How to install'}
        </button>
      </div>
      <p className="label md:hidden">Works in Chrome on a laptop or desktop</p>
      {showSteps && (
        <ol id="extension-steps" className="rise flex max-w-md flex-col gap-1.5 border-l-2 border-ink pl-4 text-[13px] text-second">
          <li>
            <span className="font-mono text-muted">1.</span> Unzip <code className="font-mono text-ink">{EXTENSION_ZIP}</code>.
          </li>
          <li>
            <span className="font-mono text-muted">2.</span> Open <code className="font-mono text-ink">chrome://extensions</code> and
            switch on <strong className="font-medium text-ink">Developer mode</strong>, top right.
          </li>
          <li>
            <span className="font-mono text-muted">3.</span> Click <strong className="font-medium text-ink">Load unpacked</strong> and
            pick the <code className="font-mono text-ink">{FOLDER}</code> folder.
          </li>
        </ol>
      )}
    </div>
  );
}

function DownloadIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11" strokeLinecap="square" />
    </svg>
  );
}
