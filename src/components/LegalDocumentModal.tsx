import React, { useState } from 'react';
import { X, ShieldCheck, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import { CURRENT_TERMS_VERSION } from '../shared/seedData';

interface LegalDocumentModalProps {
  open: boolean;
  initialSection?: 'terms' | 'privacy' | 'cookies' | 'refunds';
  onClose: () => void;
  onAcceptAndClose?: () => void;
}

export const LegalDocumentModal: React.FC<LegalDocumentModalProps> = ({
  open,
  initialSection = 'terms',
  onClose,
  onAcceptAndClose,
}) => {
  const [expandedAll, setExpandedAll] = useState(false);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-doc-modal-title"
      className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#fff1f1] text-[#ff2f2f] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="legal-doc-modal-title" className="text-base sm:text-lg font-bold text-zinc-950">
                Terms & Conditions, Privacy & Refund Policy
              </h2>
              <p className="text-xs text-zinc-500">
                Easy Eats Manendragarh · Version {CURRENT_TERMS_VERSION}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policy modal"
            className="w-9 h-9 rounded-full hover:bg-zinc-100 flex items-center justify-center text-zinc-600 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-sm text-zinc-700 leading-relaxed">
          {/* Quick Plain-Language Summary */}
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-950 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>Plain-Language Summary</span>
            </div>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                We serve Manendragarh, Chhattisgarh (within 8 km of our Ring Road dispatch hub) and
                Manendragarh Railway Station train seat delivery.
              </li>
              <li>
                All food prices, GST (5%), coupons, and wallet credits are verified before dispatch.
              </li>
              <li>
                Promotional WhatsApp/SMS offers are strictly opt-in and can be switched off anytime
                in Profile → Privacy & Terms or by replying STOP.
              </li>
            </ul>
          </div>

          <section
            id="legal-terms"
            className={`space-y-2 ${initialSection === 'terms' ? 'ring-1 ring-[#ff2f2f]/20 bg-[#fff9f9] p-4 rounded-2xl' : ''}`}
          >
            <h3 className="text-sm font-bold text-zinc-950">1. Terms of Service & Eligibility</h3>
            <p>
              By creating an Easy Eats customer account or placing an order, you confirm that you
              are at least 18 years old (or ordering under parental supervision) and are providing
              accurate contact and delivery details within Manendragarh (PIN 497442). Multi-kitchen
              carts are consolidated into one delivery under a single order number.
            </p>
          </section>

          <section
            id="legal-privacy"
            className={`space-y-2 ${initialSection === 'privacy' ? 'ring-1 ring-[#ff2f2f]/20 bg-[#fff9f9] p-4 rounded-2xl' : ''}`}
          >
            <h3 className="text-sm font-bold text-zinc-950">
              2. Privacy Policy, Permissions & Data Deletion
            </h3>
            <p>
              We collect only your name, phone number, saved delivery locations, and order receipts
              needed to prepare and deliver food and handle support requests. Location, SMS auto-OTP,
              and contact picker permissions are requested only when you tap those specific
              features, and every feature works smoothly even if you choose Deny.
            </p>
            <p>
              You may download a JSON copy of your personal records or permanently delete your saved
              addresses and support tickets and anonymize your profile anytime under{' '}
              <strong>Profile → Privacy & Terms</strong> in accordance with India&apos;s Digital
              Personal Data Protection (DPDP) Act, 2023.
            </p>
            <p className="text-xs text-zinc-500">
              Note: This policy text is an informational template for pre-launch review and should
              be reviewed by qualified legal counsel before commercial launch.
            </p>
          </section>

          {/* Click to Read All Expander */}
          {!expandedAll ? (
            <button
              type="button"
              onClick={() => setExpandedAll(true)}
              className="w-full py-3 px-4 rounded-xl border border-zinc-200 hover:border-[#ff2f2f] hover:text-[#ff2f2f] text-xs font-bold text-zinc-800 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>Click to read all clauses (Payments, Refunds, Cookies & Grievance Officer)</span>
              <ChevronDown className="w-4 h-4" />
            </button>
          ) : (
            <div className="space-y-5 pt-2 border-t border-zinc-100">
              <section
                id="legal-refunds"
                className={`space-y-2 ${initialSection === 'refunds' ? 'ring-1 ring-[#ff2f2f]/20 bg-[#fff9f9] p-4 rounded-2xl' : ''}`}
              >
                <h3 className="text-sm font-bold text-zinc-950">
                  3. Online Payments, Razorpay Checkout & Refunds
                </h3>
                <p>
                  UPI and Card payments are processed securely via Razorpay using server-verified
                  order amounts and HMAC signature verification. Unpaid checkout sessions expire
                  automatically after 15 minutes and restore any reserved coupon or wallet balance.
                </p>
                <p>
                  Orders can be cancelled while in <strong>Pending</strong> or{' '}
                  <strong>Confirmed</strong> status for an instant 100% refund to your Easy Eats
                  Wallet and coupon restoration. Once kitchens start preparing food, cancellations
                  are closed to prevent food waste.
                </p>
              </section>

              <section
                id="legal-cookies"
                className={`space-y-2 ${initialSection === 'cookies' ? 'ring-1 ring-[#ff2f2f]/20 bg-[#fff9f9] p-4 rounded-2xl' : ''}`}
              >
                <h3 className="text-sm font-bold text-zinc-950">
                  4. Cookies & Session Security
                </h3>
                <p>
                  Easy Eats uses strictly necessary <code>HttpOnly</code> session and refresh
                  cookies solely to keep your account signed in securely across reloads. We do not
                  sell personal information or run third-party ad trackers. You can sign out of all
                  devices immediately from Profile → Privacy & Terms.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-bold text-zinc-950">
                  5. Promotional Messaging & Opt-Out Rights
                </h3>
                <p>
                  Order confirmation and delivery status alerts are transactional. Promotional
                  offers via WhatsApp or SMS are sent only if you explicitly opt in, always include
                  &ldquo;Reply STOP to opt out&rdquo;, and can be withdrawn in one tap.
                </p>
              </section>

              <section className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-600 space-y-1">
                <div className="font-bold text-zinc-900">
                  Grievance & Compliance Desk · Easy Eats Food Services
                </div>
                <div>Ring Road Dispatch Hub, Manendragarh, Chhattisgarh 497442</div>
                <div>Email: support@easyeats.in · Helpline: +91 771 402 8890 (10:00 AM – 11:30 PM)</div>
              </section>

              <button
                type="button"
                onClick={() => setExpandedAll(false)}
                className="w-full py-2 text-xs font-semibold text-zinc-500 hover:text-zinc-800 flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Show compact view</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-11 rounded-xl border border-zinc-200 bg-white text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
          >
            Close
          </button>
          {onAcceptAndClose && (
            <button
              type="button"
              onClick={onAcceptAndClose}
              className="px-5 h-11 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              Agree & Continue
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
