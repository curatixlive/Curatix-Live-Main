# Organiser wallet, payouts and GST: owner's setup

What was built, and what only the owner can switch on.

## How the money moves

1. A customer pays through Cashfree. The money is captured on the Curatix
   Cashfree account.
2. About 3 minutes later, `wallet.assign_splits` (every 5 min) tells Cashfree
   which organiser (Cashfree "vendor") that sale belongs to, using Easy Split
   (`POST /easy-split/orders/{order_id}/split`). The organiser's share is
   ticket price (+ GST if they add it on top). The buyer fee and donations stay
   with Curatix.
3. The organiser's wallet shows that share as **pending** until the event
   ends, then as **withdrawable**.
4. The organiser asks for a payout from **Dashboard → Wallet**:
   - **General**: free, sent the next working day at 10:00 IST
     (`wallet.process_due_payouts`, every 15 min).
   - **Instant**: sent at once. Fee = admin-set % (default 0.5%) + 18% GST on
     that fee. The admin can change the %, set it to 0, or switch instant off
     (**Admin → Payouts**).
5. Curatix asks Cashfree to pay the vendor, and Cashfree pays the organiser's
   bank directly. Curatix never holds the organiser's money. A failed payout is
   retried 3 times and then returned to the wallet.
6. WhatsApp campaign costs (admin-set price per message, default ₹1) are
   deducted from the wallet before sending. Sending is refused if the wallet is
   short.

## KYC

The organiser enters their PAN, bank account + IFSC, account holder name,
business type and (optionally) GSTIN. These go straight to Cashfree's vendor
onboarding API, and Cashfree verifies them. Curatix stores only masked values
(last 4 digits). The status (pending / verified / rejected with reason) is
pulled every 10 minutes (`wallet.refresh_kyc`), or when "Check status" is
pressed.

## What the owner must do

1. **Ask Cashfree to enable Easy Split (vendors)** on the account, in sandbox
   first and then production.
2. Confirm three things with Cashfree, because their docs are ambiguous:
   - that `POST /easy-split/vendors/{id}/transfer` with
     `transfer_from=VENDOR, transfer_type=ON_DEMAND` is the call that pays a
     vendor's balance to their bank on demand (used for payouts);
   - that `transfer_type=ADJUSTMENT` from VENDOR moves money back to Curatix
     (used to collect the instant-payout fee and WhatsApp campaign costs);
   - whether production vendor KYC needs an OTP or a document upload. The API
     takes no OTP today. If Cashfree says one is required, tell us and we will
     add the step.
3. Set these in production `.env` (they are already in `.env*.example`):
   ```
   PAYOUTS_MODE=wallet
   VENDOR_PAYOUT_BACKEND=cashfree
   CASHFREE_VENDOR_SCHEDULE_OPTION=1
   ```
   The keys are the same `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY` the checkout
   already uses. Production refuses to boot with `VENDOR_PAYOUT_BACKEND=fake`.
4. Run the migrations before deploying (`wallet 0001`, `billing 0001`,
   `booking` gst column, `performers 0006`, `notifications 0019`).

`PAYOUTS_MODE=wallet` switches off the old automatic settlement release, so
nobody is paid twice.

## GST for organisers (Dashboard → Billing & GST)

- An organiser who ticks "I have GST" enters their GSTIN, legal name,
  registered address and state.
- They can choose whether Curatix emails a GST tax invoice to every buyer.
  Invoices are issued in the **organiser's** name, with their GSTIN. The
  Curatix booking fee is a separate line. Invoice numbers are
  `{last 6 of GSTIN}-{financial year}-{serial}`.
- If their prices **include** GST, nothing changes at checkout, and the invoice
  shows the GST contained in the price.
- If prices **exclude** GST and they choose "add on top" at a rate (0/5/12/18/28%),
  checkout shows a GST line. The Curatix fee is calculated on ticket + GST. The
  GST goes to the organiser with their share, because they remit it.

Curatix does not file GST returns for organisers.
