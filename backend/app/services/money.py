"""Calculs monétaires exacts (Decimal, jamais de float)."""

from decimal import ROUND_HALF_UP, Decimal

from app.models import Currency

# Précision de règlement : centimes pour l'euro, unités pour le franc CFA.
DECIMALS = {Currency.EUR: 2, Currency.XOF: 0, Currency.XAF: 0}

# Plafond de sécurité : au-delà, une saisie est forcément une erreur (et dépasserait la précision en base).
MAX_AMOUNT = Decimal(10) ** 12

# Parité fixe officielle : 1 EUR = 655,957 XOF = 655,957 XAF.
CFA_PER_EUR = Decimal("655.957")


def round_amount(value: Decimal, currency: Currency) -> Decimal:
    return value.quantize(Decimal(1).scaleb(-DECIMALS[currency]), rounding=ROUND_HALF_UP)


def line_amount(quantity: Decimal, unit_price: Decimal, currency: Currency) -> Decimal:
    return round_amount(quantity * unit_price, currency)


def convert(amount: Decimal, source: Currency, target: Currency) -> Decimal:
    """Conversion indicative EUR <-> FCFA à la parité fixe."""
    if source == target:
        return amount
    if source == Currency.EUR:
        return round_amount(amount * CFA_PER_EUR, target)
    if target == Currency.EUR:
        return round_amount(amount / CFA_PER_EUR, target)
    raise ValueError("Conversion directe XOF <-> XAF non prise en charge.")
