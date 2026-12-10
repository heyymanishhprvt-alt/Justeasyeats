# Easy Eats — Customer App

A food delivery **customer app** only: browse the menu, build a cart, check out, and track your order.
There is **no admin panel and no rider app**.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

Production:

```bash
npm run build
npm start            # serves the built app + API on PORT (default 3000)
```

Other scripts: `npm test` (pricing / checkout / search tests), `npm run lint` (type-check).

## What the customer can do

- Browse one unified menu, search by dish / category / kitchen name, Veg-only filter
- Product details with variants and add-ons, one cart across kitchens
- Saved addresses (add / select / delete) with delivery-radius check
- Coupons, wallet credit, UPI / Card / Cash on delivery at checkout
- Order history, live order tracking, cancel, reorder
- Wallet and transactions, Refer & Earn, Help & Support, privacy and account requests

## How orders move without an admin or rider

Nobody operates the other side, so the server advances every new order automatically:
Placed → Confirmed (10s) → Preparing (25s) → Out for delivery (90s) → Delivered (150s).
Set `ORDER_SPEED=5` to make that 5x faster when demoing. The app refreshes every 4s while an order is active.

## Important: this is a demo backend

`server.ts` keeps everything **in memory** (menu, one demo customer, orders, wallet) and resets on restart.
Payments are simulated and there is no real login. To go live you will need a database, real
authentication (OTP), a payment gateway and a way to manage the menu.

## Where things live

- `server.ts` — Express API + order progress simulator
- `src/shared/seedData.ts` — the menu, kitchens, coupons, demo customer
- `src/shared/pricing.ts`, `orderEngine.ts` — price, coupon, delivery fee, tax, multi-kitchen order logic
- `src/components/` — customer screens
