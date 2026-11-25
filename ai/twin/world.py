"""The twin's world: what it sells, who buys, the calendar. Plain data, no randomness here.

Products are real items from RATION's catalogue (supabase/seeds/catalog.sql slugs, prices in paise),
so a twin's demand can be mapped onto the real catalogue. Segments follow Test Set 1's personas
(ration-test testset/hyderabad.mjs) so the twin and the test set describe the same city.
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field

# --------------------------------------------------------------------------------------------
# Products: (slug, department, price in paise, popularity within the department, units per line
# (choices, weights), elasticity, perishable waste a night, tax rate, supplier key)
# --------------------------------------------------------------------------------------------
MILK = "amul-toned-milk-500ml"
ATTA = "aashirvaad-whole-wheat-atta-5kg"
OIL = "fortune-sunflower-oil-1l"
ICE_CREAM = "amul-vanilla-ice-cream-tub-1l"


@dataclass(frozen=True)
class Product:
    slug: str
    name: str
    dept: str
    price: int
    unit_label: str
    weight: float
    qty: tuple = ((1,), (1.0,))
    elasticity: float = -0.8
    waste: float = 0.0
    tax: float = 0.05
    supplier: str = "fmcg"
    case: int = 6
    varies: bool = False  # its price moves on a schedule (offers), so elasticity can be measured


PRODUCTS: list[Product] = [
    Product(MILK, "Amul Toned Milk", "dairy-bread-eggs", 2900, "500 ml", 10, ((1, 2, 3), (0.5, 0.4, 0.1)), -0.3, 0.03, 0.0, "dairy", 24),
    Product("heritage-full-cream-milk-500ml", "Heritage Full Cream Milk", "dairy-bread-eggs", 3500, "500 ml", 4, ((1, 2), (0.6, 0.4)), -0.4, 0.03, 0.0, "dairy", 24),
    Product("amul-curd-400g", "Amul Curd", "dairy-bread-eggs", 3400, "400 g", 5, waste=0.03, tax=0.0, supplier="dairy", case=12, elasticity=-0.5),
    Product("britannia-sandwich-bread-400g", "Britannia Sandwich Bread", "dairy-bread-eggs", 4800, "400 g", 5, waste=0.04, supplier="dairy", case=10, elasticity=-0.5),
    Product("eggoz-brown-eggs-6pcs", "Eggoz Brown Eggs", "dairy-bread-eggs", 8900, "6 pcs", 3, waste=0.01, tax=0.0, supplier="dairy", case=10),
    Product("amul-paneer-200g", "Amul Paneer", "dairy-bread-eggs", 9000, "200 g", 2, waste=0.02, supplier="dairy", case=10),
    Product("amul-butter-100g", "Amul Butter", "dairy-bread-eggs", 5800, "100 g", 2, tax=0.12, supplier="dairy", case=20),
    Product(ATTA, "Aashirvaad Whole Wheat Atta", "atta-rice-dal", 28900, "5 kg", 3, elasticity=-1.6, supplier="staples", case=4, varies=True),
    Product("pillsbury-whole-wheat-atta-5kg", "Pillsbury Whole Wheat Atta", "atta-rice-dal", 27500, "5 kg", 1.5, elasticity=-1.2, supplier="staples", case=4),
    Product("daawat-sona-masoori-rice-5kg", "Daawat Sona Masoori Rice", "atta-rice-dal", 47900, "5 kg", 1.5, elasticity=-1.0, supplier="staples", case=4),
    Product("india-gate-basmati-rice-1kg", "India Gate Basmati Rice", "atta-rice-dal", 19900, "1 kg", 1, supplier="staples", case=10),
    Product("tata-sampann-toor-dal-1kg", "Tata Sampann Toor Dal", "atta-rice-dal", 18900, "1 kg", 1.5, supplier="staples", case=10),
    Product(OIL, "Fortune Sunflower Oil", "oil-ghee-masala", 16900, "1 L", 2, supplier="oils", case=12, elasticity=-0.9),
    Product("freedom-sunflower-oil-1l", "Freedom Sunflower Oil", "oil-ghee-masala", 16500, "1 L", 1, supplier="oils", case=12),
    Product("amul-ghee-1l", "Amul Ghee", "oil-ghee-masala", 60900, "1 L", 0.7, tax=0.12, supplier="oils", case=6),
    Product("madhur-sugar-1kg", "Madhur Sugar", "oil-ghee-masala", 5500, "1 kg", 1.5, supplier="staples", case=10, elasticity=-0.6),
    Product("tata-salt-1kg", "Tata Salt", "oil-ghee-masala", 2800, "1 kg", 1, tax=0.0, supplier="staples", case=20, elasticity=-0.2),
    Product("everest-chicken-masala-100g", "Everest Chicken Masala", "oil-ghee-masala", 7900, "100 g", 0.6, supplier="oils", case=12),
    Product("lays-salted-potato-chips-52g", "Lay's Salted Potato Chips", "chips-namkeen", 1900, "52 g", 4, ((1, 2, 3), (0.6, 0.3, 0.1)), -1.1, tax=0.12, case=24),
    Product("bingo-salted-potato-chips-52g", "Bingo Salted Potato Chips", "chips-namkeen", 1800, "52 g", 2, tax=0.12, case=24, elasticity=-1.1),
    Product("haldirams-aloo-bhujia-400g", "Haldiram's Aloo Bhujia", "chips-namkeen", 10900, "400 g", 1.5, tax=0.12, case=12),
    Product("coca-cola-soft-drink-750ml", "Coca-Cola Soft Drink", "drinks-juices", 3800, "750 ml", 3, ((1, 2), (0.7, 0.3)), -1.2, tax=0.28, case=12, varies=True),
    Product("sprite-lemon-lime-soft-drink-750ml", "Sprite Lemon Lime Soft Drink", "drinks-juices", 4000, "750 ml", 2, tax=0.28, case=12, elasticity=-1.2),
    Product("real-mixed-fruit-juice-1l", "Real Mixed Fruit Juice", "drinks-juices", 11900, "1 L", 1, tax=0.12, case=12),
    Product("maggi-masala-instant-noodles-280g", "Maggi Masala Instant Noodles", "instant-food", 5900, "280 g", 3, ((1, 2), (0.7, 0.3)), -0.9, tax=0.12, case=24, varies=True),
    Product("sunfeast-yippee-masala-instant-noodles-280g", "Sunfeast YiPPee Masala Noodles", "instant-food", 5900, "280 g", 1.5, tax=0.12, case=24),
    Product("britannia-treat-cream-biscuits-150g", "Britannia Treat Cream Biscuits", "bakery-biscuits", 3800, "150 g", 2, tax=0.18, case=24),
    Product("britannia-rusk-300g", "Britannia Rusk", "bakery-biscuits", 5600, "300 g", 1.5, tax=0.05, case=12),
    Product("parle-sandwich-cream-biscuits-150g", "Parle Sandwich Cream Biscuits", "bakery-biscuits", 3300, "150 g", 1, tax=0.18, case=24),
    Product("cadbury-dairy-milk-chocolate-50g", "Cadbury Dairy Milk", "sweets-chocolates", 4800, "50 g", 2, tax=0.18, case=24),
    Product("haldirams-gulab-jamun-1kg", "Haldiram's Gulab Jamun", "sweets-chocolates", 19900, "1 kg", 0.6, tax=0.05, case=6),
    Product(ICE_CREAM, "Amul Vanilla Ice Cream Tub", "ice-creams-more", 20900, "1 L", 1, tax=0.18, supplier="frozen", case=6, elasticity=-1.0),
    Product("baskin-robbins-chocolate-ice-cream-tub-500ml", "Baskin Robbins Chocolate Ice Cream", "ice-creams-more", 40000, "500 ml", 0.5, tax=0.18, supplier="frozen", case=6),
    Product("tata-tea-ctc-black-tea-500g", "Tata Tea CTC", "tea-coffee-milk-drinks", 28900, "500 g", 1, supplier="staples", case=12),
    Product("surf-excel-detergent-powder-1kg", "Surf Excel Detergent Powder", "cleaners-repellents", 16900, "1 kg", 1, tax=0.18, supplier="home", case=12),
    Product("vim-dishwash-bar-3x200g", "Vim Dishwash Bar", "cleaners-repellents", 7200, "3 x 200 g", 1, tax=0.18, supplier="home", case=24),
    Product("lifebuoy-soap-4x100g", "Lifebuoy Soap", "bath-body", 14400, "4 x 100 g", 1, tax=0.18, supplier="home", case=12),
    Product("licious-chicken-curry-cut-500g", "Licious Chicken Curry Cut", "chicken-meat-fish", 18500, "500 g", 1.5, waste=0.05, tax=0.0, supplier="meat", case=6),
    Product("happilo-california-almonds-500g", "Happilo California Almonds", "dry-fruits-cereals", 59000, "500 g", 0.5, tax=0.12, supplier="dryfruit", case=6),
    Product("farmley-cashews-250g", "Farmley Cashews", "dry-fruits-cereals", 33000, "250 g", 0.5, tax=0.05, supplier="dryfruit", case=6),
    Product("pass-pass-mouth-freshener-50g", "Pass Pass Mouth Freshener", "paan-corner", 8000, "50 g", 0.5, tax=0.18, case=12),
]
DEPTS: list[str] = sorted({p.dept for p in PRODUCTS})

# Suppliers (made up): lead time in days, the share of deliveries on time and of lines delivered in
# full (planted truths), and how their cost moves each month.
SUPPLIERS = {
    "dairy": {"name": "Twin Dairy Distributors", "lead": 1, "on_time": 0.93, "fill": 0.95, "trend": 0.002},
    "staples": {"name": "Twin Staples Wholesale", "lead": 3, "on_time": 0.85, "fill": 0.9, "trend": 0.001},
    "oils": {"name": "Twin Oils and Masala", "lead": 3, "on_time": 0.78, "fill": 0.88, "trend": 0.004},
    "fmcg": {"name": "Twin FMCG Traders", "lead": 2, "on_time": 0.9, "fill": 0.92, "trend": 0.001},
    "frozen": {"name": "Twin Frozen Foods", "lead": 2, "on_time": 0.7, "fill": 0.85, "trend": 0.002},
    "home": {"name": "Twin Home Care Supplies", "lead": 4, "on_time": 0.88, "fill": 0.97, "trend": 0.0},
    "meat": {"name": "Twin Fresh Meats", "lead": 1, "on_time": 0.82, "fill": 0.8, "trend": 0.003},
    "dryfruit": {"name": "Twin Dry Fruits", "lead": 5, "on_time": 0.75, "fill": 0.9, "trend": 0.0},
}
# The planted cost trend for sunflower oil (planted truth supply.oil_cost_trend): +1.5 % a month.
OIL_TREND = 0.015

# --------------------------------------------------------------------------------------------
# Customer segments (Test Set 1's personas): share, orders a month while active, items per order,
# ordering hours, departments they lean to, payment mix, churn a month, tip share.
# --------------------------------------------------------------------------------------------
HOURS = {
    "morning_evening": [0, 0, 0, 0, 0, 1, 5, 9, 9, 6, 4, 3, 3, 2, 2, 3, 4, 6, 8, 9, 7, 4, 2, 1],
    "weekend_morning": [0, 0, 0, 0, 0, 0, 2, 5, 8, 9, 9, 7, 5, 4, 3, 3, 4, 5, 6, 5, 4, 2, 1, 0],
    "evening": [0, 0, 0, 0, 0, 0, 1, 3, 4, 3, 2, 2, 3, 2, 2, 2, 3, 6, 9, 10, 9, 6, 3, 1],
    "late": [3, 2, 1, 0, 0, 0, 0, 1, 2, 2, 2, 3, 4, 3, 3, 3, 4, 5, 6, 7, 8, 9, 8, 6],
    "morning": [0, 0, 0, 0, 0, 2, 7, 10, 9, 8, 6, 4, 3, 2, 2, 2, 3, 4, 3, 2, 1, 0, 0, 0],
    "day": [0, 0, 0, 0, 0, 0, 1, 3, 4, 5, 6, 6, 6, 5, 4, 4, 5, 6, 6, 5, 4, 2, 1, 0],
}


@dataclass(frozen=True)
class Segment:
    key: str
    share: float
    per_month: float
    items: tuple
    hours: str
    lean: dict = field(default_factory=dict)
    pay: dict = field(default_factory=dict)
    churn: float = 0.04
    budget: int = 400000  # median monthly grocery budget with RATION, paise


SEGMENTS: list[Segment] = [
    Segment("family_topup", 0.24, 4.2, (3, 7), "morning_evening", {"dairy-bread-eggs": 3, "bakery-biscuits": 1.5}, {"upi": 0.6, "card": 0.08, "cod": 0.28, "ration_wallet": 0.04}, 0.035, 500000),
    Segment("family_monthly", 0.12, 1.6, (8, 16), "weekend_morning", {"atta-rice-dal": 3, "oil-ghee-masala": 3, "cleaners-repellents": 2, "tea-coffee-milk-drinks": 1.5}, {"upi": 0.55, "card": 0.15, "cod": 0.25, "ration_wallet": 0.05}, 0.03, 900000),
    Segment("working_couple", 0.15, 5.0, (4, 9), "evening", {"dairy-bread-eggs": 2, "instant-food": 1.5, "drinks-juices": 1.2}, {"upi": 0.62, "card": 0.25, "cod": 0.08, "ration_wallet": 0.05}, 0.04, 700000),
    Segment("bachelor", 0.18, 3.4, (1, 4), "late", {"chips-namkeen": 3, "drinks-juices": 3, "instant-food": 3, "ice-creams-more": 2, "paan-corner": 1}, {"upi": 0.78, "card": 0.07, "cod": 0.13, "ration_wallet": 0.02}, 0.07, 250000),
    Segment("student", 0.10, 2.2, (1, 4), "late", {"chips-namkeen": 3, "instant-food": 3, "sweets-chocolates": 2}, {"upi": 0.86, "card": 0.02, "cod": 0.12}, 0.08, 120000),
    Segment("elderly", 0.07, 3.0, (3, 8), "morning", {"dairy-bread-eggs": 2, "atta-rice-dal": 1.5, "tea-coffee-milk-drinks": 1.5}, {"upi": 0.25, "card": 0.05, "cod": 0.68, "ration_wallet": 0.02}, 0.025, 350000),
    Segment("occasional", 0.14, 0.7, (2, 6), "day", {}, {"upi": 0.6, "card": 0.12, "cod": 0.26, "ration_wallet": 0.02}, 0.09, 200000),
]
# Customers who care most about being on time (planted truth customers.late_churn): this share of
# every segment leaves after its second late delivery (with LATE_CHURN_PROB); others ignore lateness.
PUNCTUAL_SHARE = 0.25
LATE_CHURN_PROB = 0.9

# --------------------------------------------------------------------------------------------
# Calendar effects (planted truths)
# --------------------------------------------------------------------------------------------
WEEKDAY = [1.22, 0.92, 0.9, 0.93, 0.97, 1.05, 1.18]  # Sunday first, as Test Set 1
SALARY_DAYS = (1, 2, 3)  # days of the month
MILK_SALARY_LIFT = 0.30  # milk units +30 % on salary days
RAIN_ORDER_LIFT = 1.15
RAIN_TRAVEL_SLOWDOWN = 1.35
HEAT_LEAN = {"ice-creams-more": 3.0, "drinks-juices": 2.0}
RAIN_BY_MONTH = [0.02, 0.02, 0.03, 0.06, 0.1, 0.35, 0.5, 0.5, 0.45, 0.3, 0.12, 0.03]
HEAT_MONTHS = (4, 5)  # April and May afternoons: a heat day with HEAT_PROB, in spells
HEAT_PROB = 0.45
PROMISE_MINUTES = 15

FESTIVALS = [
    *[(d, "Diwali", 3, 1.6, {"sweets-chocolates": 4, "dry-fruits-cereals": 4, "oil-ghee-masala": 2, "paan-corner": 2}) for d in ("2023-11-12", "2024-11-01", "2025-10-20", "2026-11-08", "2027-10-29")],
    *[(d, "Dussehra", 2, 1.3, {"sweets-chocolates": 2, "paan-corner": 3}) for d in ("2023-10-24", "2024-10-12", "2025-10-02", "2026-10-20")],
    *[(d, "Ganesh Chaturthi", 1, 1.3, {"paan-corner": 3, "sweets-chocolates": 2}) for d in ("2024-09-07", "2025-08-27", "2026-09-14")],
    *[(d, "Sankranti", 2, 1.35, {"oil-ghee-masala": 3, "atta-rice-dal": 2, "sweets-chocolates": 2}) for d in ("2024-01-15", "2025-01-14", "2026-01-14", "2027-01-14")],
    *[(d, "Ugadi", 1, 1.25, {"paan-corner": 2}) for d in ("2024-04-09", "2025-03-30", "2026-03-19")],
    *[(d, "Ramzan (Eid)", 2, 1.25, {"dry-fruits-cereals": 4, "chicken-meat-fish": 3, "oil-ghee-masala": 2}) for d in ("2024-04-10", "2025-03-31", "2026-03-20")],
    *[(d, "New Year's Eve", 0, 1.55, {"drinks-juices": 4, "chips-namkeen": 4, "ice-creams-more": 2}) for d in ("2023-12-31", "2024-12-31", "2025-12-31", "2026-12-31")],
]


def festival_on(day: dt.date):
    """(name, lift, lean) for a festival day or the days running up to it (half the lift), else None."""
    for d, name, before, lift, lean in FESTIVALS:
        fd = dt.date.fromisoformat(d)
        k = (fd - day).days
        if 0 <= k <= before:
            share = 1.0 if k == 0 else 0.5
            return name if k == 0 else f"{name} (eve)", 1 + (lift - 1) * share, {dk: 1 + (v - 1) * share for dk, v in lean.items()}
    return None


# --------------------------------------------------------------------------------------------
# AI features the twin's people use, with how often they accept, edit or reject (planted truth
# service.acceptance), how quickly the model answers and how long a person takes to decide.
# --------------------------------------------------------------------------------------------
AI_FEATURES = {
    "admin_reorder": {"name": "Assistant: purchase orders to place", "accept": 0.66, "edit": 0.22, "reject": 0.12, "latency_ms": 900, "decide_min": 45, "note_share": 0.5},
    "support_reply_draft": {"name": "Support reply drafts", "accept": 0.52, "edit": 0.30, "reject": 0.18, "latency_ms": 2400, "decide_min": 3, "note_share": 0.35},
    "voice_order": {"name": "Voice ordering", "accept": 0.78, "edit": 0.12, "reject": 0.10, "latency_ms": 1300, "decide_min": 0.5, "note_share": 0.05},
}
VOICE_SHARE = 0.06  # orders started by voice
# Where a customer wants a refund to go (customer_preferences.refund_to). The whole-refund rule
# (migration 0093): a refund goes back whole to the RATION wallet or the online payment, as the
# customer chose; an order paid on delivery can only get it in the wallet.
REFUND_TO_WALLET_SHARE = 0.6


def refund_to_wallet(customer: int) -> bool:
    """The customer's choice, fixed per customer and drawn from no random stream (so the rest of the
    twin is the same with or without it)."""
    return (customer * 7919 + 13) % 100 < REFUND_TO_WALLET_SHARE * 100
