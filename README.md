# Resham, a jewellery shop

### [Open the live demo](https://devrajpandey1606.github.io/resham-jewellery/)

![The opening page: an emerald ring in raspberry satin, with a string of pearls](docs/opening.jpg)

A full-stack jewellery shop: a storefront, a server, a database and a staff dashboard, written without any framework or package to install. Every picture was made by the small 3D path tracer in `studio/`.

| The collection | Design a ring | On a phone |
| --- | --- | --- |
| ![Wall of jewellery pictures](docs/collection.jpg) | ![Ring designer](docs/design.jpg) | ![Phone view](docs/phone.jpg) |

**For customers:** light that follows the mouse or finger, prices that show their own sum, a ring designer, a quote of the day, accounts, orders, visit booking and a ring size guide.

**For staff:** orders, visits, stock, photos, live metal prices, and a separate sign-in and permissions for each employee.

| Staff roles | Market prices |
| --- | --- |
| ![Staff and their roles, with test names](docs/staff.jpg) | ![Prices that follow the market](docs/prices.jpg) |

**Built with** HTML, CSS and JavaScript in front, and C# with SQLite behind.

> The live demo is the storefront only, because GitHub Pages cannot run a server. There, bags and orders stay in your own browser and prices are samples. Run it as below for accounts, staff tools, stock and live prices. The shop is made up, and no payment is taken.

## Run the whole shop

You need Windows 10 or 11. Download this repository (**Code**, then **Download ZIP**), unzip it, and carry on here.

**To run it:** double-click `Start the shop.cmd`. The shop opens at http://localhost:8347/ and stays open until you close that window. Nothing needs installing: it uses the C# compiler and SQLite database that are part of Windows.

**First time:** open http://localhost:8347/staff.html and choose your staff name and password. Only this computer can do that, and only once. There is no way to recover it except through another staff member's account, so keep it safe.

| Folder | What is in it |
| --- | --- |
| `site/` | The pages, styles, scripts and pictures |
| `server/` | The server: `Server.cs` (web and safety), `Shop.cs` (prices, orders, accounts), `Db.cs` (database) |
| `data/` | **Your real data:** `shop.db`, photos you add, and a backup for each of the last 7 days used. Copy this folder somewhere safe regularly, and never publish it |
| `studio/` | The tool that made the pictures. The shop does not need it |

## What staff can do

- See orders and visits as they arrive, change their status, and download them as spreadsheets
- Add, change or hide pieces, with photos and stock. A cancelled order puts its pieces back on sale
- Let metal prices follow the market, or set them by hand. Stone prices are always set by hand
- Count stock. Every order lowers it, and at zero the piece shows as out of stock
- See customers, and make a one-day code for anyone who forgets their password
- Change the shop's details. The owner can see a list of every change and who made it

## Who may do what

Each employee has their own username and password, and the server refuses anything outside their functions. The owner adds people on the staff page, under Staff.

| Role | May do |
| --- | --- |
| Owner | Everything. Only an owner can add, change or turn off staff |
| Manager | Orders, cancelling, visits, pieces, prices, customers, payment gateway |
| Supervisor | Orders, cancelling, visits, pieces, payment gateway |
| Sales | Open and recent orders, visits. No cancelling, no customer list |
| Stock keeper | Stock, photos and descriptions. Nothing that sets a price |
| Custom | Any mix you tick |

A new employee must swap their first password for their own before they see anything. When somebody leaves, untick **Can sign in**: they are out at once, and their name stays in the records.

After the first start, change pieces and prices on the staff page. `site/shop.js` and `server/seed.json` are only the starting set, and `shop.js` is also what shows if `site/index.html` is opened as a plain file. In that case it is a demonstration that keeps orders in that browser.

## How prices follow the market

Every hour the server reads the world price of gold and platinum in rupees from gold-api.com, with xaus.com as a backup for gold. It adds the percentage on the Prices page (17.5% for gold, 15.4% for platinum: import duty and market premium), then works out 22K, 18K and platinum. Compare the 22K rate with other jewellers now and then and adjust the percentage if it drifts, especially when import duty changes.

- A jump of more than 8% waits for somebody to accept it
- If the price cannot be fetched, the last good one stays
- A customer already at the checkout can finish at the price they saw for 30 minutes

## Adding a payment gateway

None is included. The shop's owner chooses one, then the owner, a manager or a supervisor adds it on the staff page, under Payments: its name, and the payment link or page the gateway provides. From then on customers can choose to pay online, and staff mark each order as paid when the money arrives. Every change of gateway is recorded with who made it.

A developer can later connect a gateway that confirms payments by itself. The place for it is marked in `server/Shop.cs`.

## How it moves

All animation lives in `site/motion.js` and `site/motion.css`, around one idea: light passing over silk. Pictures unveil from their own colour, a piece grows out of the wall into its page, a new stone's colour spreads across the ring designer, and pieces fly into the bag. Only transforms and opacity move, so phones stay smooth. Weak devices get a still opening picture, and visitors who ask their device for less motion get none.

## How it is kept safe

- The server works out every price itself. An order with a wrong or outdated price is refused
- Passwords are stored only as slow, salted hashes (PBKDF2, SHA-512, 210,000 rounds), and guessing is blocked after a few tries
- Other websites cannot send orders or changes in a visitor's name
- Two people cannot book the same time, or buy the last piece twice

Check it at any time with `server\test.ps1` and `server\test-market.ps1`. Both use a throwaway database.

The shop has no link to the staff page. Staff open its address directly.

## Before real customers use it

- It answers **this computer only**. Going online needs a Windows host with HTTPS, or moving the server to another host's system
- No payment gateway is connected. Add the owner's own under Payments
- No emails or texts are sent, so staff call customers
- The name, address, rates, prices and pieces are samples. The shop also needs its own privacy and returns policy
