
'use client';

import { useState } from 'react';
import Link from 'next/link';

export function HelpButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="fixed bottom-5 right-5 z-40 rounded-full bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-800"
      >
        Help / How to use the app
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2
                  id="help-title"
                  className="text-xl font-bold text-gray-900"
                >
                  How can we help?
                </h2>
                <p className="mt-1 text-sm text-gray-600">
                  Learn how to use LyephAgric AI.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2 text-gray-500 hover:bg-gray-100"
              >
                Close
              </button>
            </div>

            <div className="mt-5 grid gap-3">
              <Link
                href="/help"
                onClick={() => setOpen(false)}
                className="rounded-xl border p-4 hover:bg-gray-50"
              >
                <strong>Help Centre</strong>
                <p className="mt-1 text-sm text-gray-600">
                  Find guides for farms, livestock, marketplace and finance.
                </p>
              </Link>

              <Link
                href="/help/getting-started"
                onClick={() => setOpen(false)}
                className="rounded-xl border p-4 hover:bg-gray-50"
              >
                <strong>Getting started</strong>
                <p className="mt-1 text-sm text-gray-600">
                  Learn how to set up your farm and account.
                </p>
              </Link>

              <Link
                href="/support/new"
                onClick={() => setOpen(false)}
                className="rounded-xl border p-4 hover:bg-gray-50"
              >
                <strong>Contact support</strong>
                <p className="mt-1 text-sm text-gray-600">
                  Get assistance with an account, order or payment.
                </p>
              </Link>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
