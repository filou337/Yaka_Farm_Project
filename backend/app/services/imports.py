"""Import initial Excel (.xlsx) ou CSV : lecture, correspondance, aperçu contrôlé, confirmation.

Principes :
- rien n'est publié avant confirmation : les lignes vivent dans import_rows ;
- chaque ligne passe par les MÊMES services que la saisie (aucun contrôle allégé pour l'import) ;
  l'aperçu les exécute dans un point de sauvegarde annulé ;
- les opérations importées arrivent « à valider » et sont validées par le circuit normal ;
- une ligne déjà importée (même contenu) est signalée en doublon.
"""

import csv
import hashlib
import io
import json
import re
import unicodedata
import uuid
import zipfile
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Activity, Currency, Direction, ImportBatch, ImportKind, ImportRow, ImportRowStatus, ImportStatus, Location,
    Membership, MovementKind, Operation, OperationStatus, OperationType, Product, Project, TreasuryAccount,
)
from app.services import audit, operations, stocks

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 5000
MAX_COLUMNS = 50
MAX_UNZIPPED = 60 * 1024 * 1024  # un .xlsx est une archive : taille décompressée bornée (anti « zip bomb »)


class ImportError_(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


# ------------------------------------------------------------------ champs attendus

@dataclass(frozen=True)
class Field:
    key: str
    label: str
    required: bool = False
    allow_default: bool = False  # peut recevoir une valeur fixe pour tout le fichier
    synonyms: tuple[str, ...] = ()


FIELDS: dict[ImportKind, list[Field]] = {
    ImportKind.OPERATIONS: [
        Field("type", "Type (vente / achat)", True, True, ("type", "nature", "sens", "operation", "mouvement")),
        Field("op_date", "Date", True, True, ("date", "jour", "dateoperation")),
        Field("account", "Caisse ou compte", True, True, ("caisse", "compte", "tresorerie", "banque", "paiement")),
        Field("activity", "Activité", False, True, ("activite", "culture", "atelier", "filiere")),
        Field("location", "Lieu de stockage", False, True, ("lieu", "magasin", "depot", "stock", "entrepot")),
        Field("category", "Catégorie (achats)", False, True, ("categorie", "poste", "rubrique")),
        Field("counterparty", "Client / fournisseur", False, False, ("client", "fournisseur", "tiers", "acheteur", "vendeur")),
        Field("product", "Produit", False, False, ("produit", "article", "denree", "marchandise")),
        Field("label", "Libellé", False, False, ("libelle", "designation", "description", "intitule", "objet")),
        Field("quantity", "Quantité", False, False, ("quantite", "qte", "qty", "nombre", "poids")),
        Field("unit_price", "Prix unitaire", False, False, ("prixunitaire", "pu", "prix", "tarif")),
        Field("amount", "Montant total", False, False, ("montant", "total", "somme", "valeur")),
        Field("note", "Note", False, False, ("note", "commentaire", "remarque", "observation")),
    ],
    ImportKind.STOCK_OPENING: [
        Field("product", "Produit", True, False, ("produit", "article", "denree")),
        Field("location", "Lieu de stockage", True, True, ("lieu", "magasin", "depot", "entrepot")),
        Field("quantity", "Quantité", True, False, ("quantite", "qte", "qty", "stock", "poids")),
        Field("value", "Valeur totale", False, False, ("valeur", "montant", "cout", "total")),
        Field("currency", "Devise de la valeur", False, True, ("devise", "monnaie")),
        Field("mov_date", "Date du stock", True, True, ("date", "jour")),
    ],
}


def _norm(text: object) -> str:
    """'Prix Unitaire (€)' -> 'prixunitaire' : minuscules, sans accents ni ponctuation."""
    s = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def suggest_mapping(kind: ImportKind, headers: list[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    used: set[str] = set()
    for f in FIELDS[kind]:
        for h in headers:
            n = _norm(h)
            if h in used or not n:
                continue
            if n == _norm(f.key) or n in f.synonyms or any(n.startswith(syn) for syn in f.synonyms if len(syn) > 3):
                out[f.key] = h
                used.add(h)
                break
    return out


# ------------------------------------------------------------------ lecture du fichier

def _cell(v: object) -> str:
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.date().isoformat() if v.time() == datetime.min.time() else v.isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, float):
        return repr(v)  # 0.1 reste "0.1" ; pas d'arrondi binaire visible
    return str(v).strip()


def read_file(filename: str, content: bytes) -> tuple[list[str], list[dict[str, str]]]:
    if len(content) > MAX_BYTES:
        raise ImportError_("too_large", "Fichier trop volumineux (5 Mo au maximum).")
    name = filename.lower()
    if name.endswith(".xlsx"):
        table = _read_xlsx(content)
    elif name.endswith(".csv") or name.endswith(".txt"):
        table = _read_csv(content)
    else:
        raise ImportError_("bad_format", "Format non pris en charge : utilisez un fichier .xlsx ou .csv.")

    rows = [r for r in table if any(c for c in r)]
    if not rows:
        raise ImportError_("empty", "Le fichier est vide.")
    headers = [h or f"Colonne {i + 1}" for i, h in enumerate(rows[0])]
    if len(headers) > MAX_COLUMNS:
        raise ImportError_("too_many_columns", f"{MAX_COLUMNS} colonnes au maximum.")
    if len(set(headers)) != len(headers):
        raise ImportError_("duplicate_headers", "Deux colonnes portent le même titre : renommez-les.")
    data = rows[1:]
    if len(data) > MAX_ROWS:
        raise ImportError_("too_many_rows", f"{MAX_ROWS} lignes au maximum par fichier.")
    if not data:
        raise ImportError_("no_data", "Le fichier ne contient que la ligne d'en-tête.")
    return headers, [{h: (r[i] if i < len(r) else "") for i, h in enumerate(headers)} for r in data]


def _read_xlsx(content: bytes) -> list[list[str]]:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED:
                raise ImportError_("too_large", "Fichier Excel trop volumineux une fois décompressé.")
    except zipfile.BadZipFile as e:
        raise ImportError_("unreadable", "Fichier Excel illisible.") from e
    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as e:  # fichier corrompu ou pas un vrai .xlsx
        raise ImportError_("unreadable", "Fichier Excel illisible.") from e
    try:
        ws = wb.worksheets[0]
        out = []
        for i, row in enumerate(ws.iter_rows(values_only=True, max_col=MAX_COLUMNS + 1)):
            if i > MAX_ROWS + 1:
                raise ImportError_("too_many_rows", f"{MAX_ROWS} lignes au maximum par fichier.")
            out.append([_cell(v) for v in row])
        # Retirer les colonnes vides en fin de ligne
        width = max((max((j + 1 for j, c in enumerate(r) if c), default=0) for r in out), default=0)
        return [r[:width] for r in out]
    finally:
        wb.close()


def _read_csv(content: bytes) -> list[list[str]]:
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            text = content.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ImportError_("encoding", "Encodage du fichier non reconnu.")
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=";,\t")
        delimiter = dialect.delimiter
    except csv.Error:
        delimiter = ";" if sample.count(";") >= sample.count(",") else ","
    return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text), delimiter=delimiter)]


# ------------------------------------------------------------------ interprétation des valeurs

def parse_decimal(text: str) -> Decimal | None:
    """Accepte « 1 250,50 », « 1.250,50 », « 1,250.50 », « 1250.5 », « 1 250 FCFA »."""
    s = re.sub(r"[\s  ]", "", text or "")
    s = re.sub(r"(?i)(eur|€|xof|xaf|fcfa|cfa|f)$", "", s)
    if not s:
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".") if s.count(",") == 1 else s.replace(",", "")
    try:
        return Decimal(s)
    except InvalidOperation:
        raise ValueError(f"« {text} » n'est pas un nombre") from None


def parse_date(text: str) -> date:
    s = (text or "").strip()
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?", s)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        m = re.fullmatch(r"(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})", s)
        if not m:
            raise ValueError(f"date « {text} » non reconnue (format attendu : JJ/MM/AAAA)")
        d, mo, y = map(int, m.groups())
        if y < 100:
            y += 2000
    try:
        return date(y, mo, d)
    except ValueError:
        raise ValueError(f"date « {text} » impossible") from None


_SALE = {"vente", "ventes", "v", "sale", "recette", "encaissement", "entree"}
_PURCHASE = {"achat", "achats", "a", "depense", "depenses", "purchase", "decaissement", "sortie", "charge"}


def parse_type(text: str) -> OperationType:
    n = _norm(text)
    if n in _SALE:
        return OperationType.SALE
    if n in _PURCHASE:
        return OperationType.PURCHASE
    raise ValueError(f"type « {text} » inconnu (attendu : vente ou achat)")


class _Names:
    """Résolution des noms (caisse, produit…) sans tenir compte des accents ni des majuscules."""

    def __init__(self, db: Session, project_id: uuid.UUID):
        def index(model):
            return {_norm(o.name): o for o in db.scalars(select(model).where(model.project_id == project_id)).all()}

        self.cfa = db.get(Project, project_id).cfa_currency
        self.accounts = index(TreasuryAccount)
        self.activities = index(Activity)
        self.products = index(Product)
        self.locations = index(Location)

    @staticmethod
    def find(table: dict, text: str, what: str):
        if not text:
            return None
        found = table.get(_norm(text))
        if found is None:
            raise ValueError(f"{what} « {text} » inconnu(e) : créez-le dans Paramètres ou corrigez le fichier")
        return found


# ------------------------------------------------------------------ préparation d'une ligne

def _value(row: ImportRow, field: str, mapping: dict, defaults: dict) -> str:
    col = mapping.get(field)
    v = (row.raw.get(col) or "").strip() if col else ""
    return v or str(defaults.get(field) or "").strip()


def _prepare_operation(row: ImportRow, mapping: dict, defaults: dict, names: _Names, filename: str) -> operations.OperationInput:
    get = lambda f: _value(row, f, mapping, defaults)  # noqa: E731
    errors = []

    def attempt(fn, *args):
        try:
            return fn(*args)
        except ValueError as e:
            errors.append(str(e))
            return None

    op_type = attempt(parse_type, get("type")) if get("type") else errors.append("type manquant")
    op_date = attempt(parse_date, get("op_date")) if get("op_date") else errors.append("date manquante")
    account = attempt(names.find, names.accounts, get("account"), "Caisse") if get("account") else errors.append("caisse manquante")
    activity = attempt(names.find, names.activities, get("activity"), "Activité")
    location = attempt(names.find, names.locations, get("location"), "Lieu")
    product = attempt(names.find, names.products, get("product"), "Produit")
    quantity = attempt(parse_decimal, get("quantity"))
    unit_price = attempt(parse_decimal, get("unit_price"))
    amount = attempt(parse_decimal, get("amount"))
    if errors:
        raise ValueError(" ; ".join(errors))

    quantity = quantity if quantity is not None else Decimal(1)
    if quantity <= 0:
        raise ValueError("la quantité doit être positive")
    if unit_price is None:
        if amount is None:
            raise ValueError("indiquez un prix unitaire ou un montant total")
        unit_price = amount / quantity
    elif amount is not None and abs(unit_price * quantity - amount) > Decimal("0.01") * max(Decimal(1), amount / 100):
        raise ValueError(f"montant {amount} incohérent avec {quantity} × {unit_price}")

    note = " — ".join(x for x in (get("note"), f"Import {filename}, ligne {row.line_no}") if x)
    return operations.OperationInput(
        type=op_type, op_date=op_date, account_id=account.id, activity_id=activity.id if activity else None,
        location_id=location.id if location else None, category=get("category") or None,
        counterparty=get("counterparty") or None, note=note[:1000],
        lines=[operations.LineInput(
            label=get("label") or "", quantity=quantity, unit_price=unit_price.quantize(Decimal("0.000001")),
            product_id=product.id if product else None,
        )],
    )


def _prepare_stock(row: ImportRow, mapping: dict, defaults: dict, names: _Names) -> stocks.MoveRequest:
    get = lambda f: _value(row, f, mapping, defaults)  # noqa: E731
    errors = []

    def attempt(fn, *args):
        try:
            return fn(*args)
        except ValueError as e:
            errors.append(str(e))
            return None

    product = attempt(names.find, names.products, get("product"), "Produit") if get("product") else errors.append("produit manquant")
    location = attempt(names.find, names.locations, get("location"), "Lieu") if get("location") else errors.append("lieu manquant")
    quantity = attempt(parse_decimal, get("quantity")) if get("quantity") else errors.append("quantité manquante")
    value = attempt(parse_decimal, get("value"))
    mov_date = attempt(parse_date, get("mov_date")) if get("mov_date") else errors.append("date manquante")
    currency = None
    if get("currency"):
        code = _norm(get("currency")).upper()
        if code in ("FCFA", "CFA", "F"):
            currency = names.cfa
            if currency is None:
                errors.append("franc CFA du projet non choisi (Paramètres)")
        elif code in ("EUR", "EURO", "EUROS"):
            currency = Currency.EUR
        elif code in ("XOF", "XAF"):
            currency = Currency(code)
            if currency != names.cfa:
                errors.append(f"devise {code} différente du franc CFA du projet ({names.cfa.value if names.cfa else 'non choisi'})")
        else:
            errors.append(f"devise « {get('currency')} » inconnue (EUR, FCFA, XOF ou XAF)")
    if errors:
        raise ValueError(" ; ".join(errors))
    if quantity <= 0:
        raise ValueError("la quantité doit être positive")
    if value is not None and value < 0:
        raise ValueError("la valeur ne peut pas être négative")
    return stocks.MoveRequest(
        product_id=product.id, location_id=location.id, direction=Direction.IN, kind=MovementKind.OPENING,
        quantity=quantity, mov_date=mov_date, value=value, currency=currency or Currency.EUR,
        reason=f"Stock de départ (import, ligne {row.line_no})",
    )


def _hash(kind: ImportKind, prepared) -> str:
    if isinstance(prepared, operations.OperationInput):
        l = prepared.lines[0]
        key = [prepared.type.value, prepared.op_date.isoformat(), str(prepared.account_id), str(l.product_id), l.label,
               str(l.quantity.normalize()), str(l.unit_price.normalize()), prepared.counterparty or ""]
    else:
        key = [str(prepared.product_id), str(prepared.location_id), str(prepared.quantity.normalize()), prepared.mov_date.isoformat()]
    return hashlib.sha256(json.dumps([kind.value, *key]).encode()).hexdigest()


# ------------------------------------------------------------------ cycle du lot

def create_batch(db: Session, actor: Membership, kind: ImportKind, filename: str, content: bytes) -> ImportBatch:
    headers, rows = read_file(filename, content)
    batch = ImportBatch(
        project_id=actor.project_id, kind=kind, filename=filename[:255], file_hash=hashlib.sha256(content).hexdigest(),
        headers=headers, mapping=suggest_mapping(kind, headers), defaults={}, row_count=len(rows), created_by=actor.user_id,
    )
    batch.rows = [ImportRow(line_no=i + 2, raw=r) for i, r in enumerate(rows)]
    db.add(batch)
    db.flush()
    audit.record(db, "import.uploaded", project_id=actor.project_id, actor_id=actor.user_id, entity="import_batch", entity_id=batch.id,
                 after={"filename": batch.filename, "kind": kind.value, "rows": len(rows), "file_hash": batch.file_hash})
    return batch


def get_batch(db: Session, project_id: uuid.UUID, batch_id: uuid.UUID, *, lock: bool = False) -> ImportBatch:
    q = select(ImportBatch).where(ImportBatch.id == batch_id, ImportBatch.project_id == project_id)
    if lock:
        q = q.with_for_update()
    batch = db.scalar(q)
    if batch is None:
        raise ImportError_("not_found", "Import introuvable.", 404)
    return batch


def _check_mapping(batch: ImportBatch, mapping: dict, defaults: dict) -> None:
    fields = {f.key: f for f in FIELDS[batch.kind]}
    for key, col in mapping.items():
        if key not in fields:
            raise ImportError_("bad_mapping", f"Champ inconnu : {key}.")
        if col and col not in batch.headers:
            raise ImportError_("bad_mapping", f"Colonne « {col} » absente du fichier.")
    for key in defaults:
        if key not in fields or not fields[key].allow_default:
            raise ImportError_("bad_mapping", f"Le champ {key} ne peut pas recevoir de valeur fixe.")
    missing = [f.label for f in fields.values() if f.required and not mapping.get(f.key) and not str(defaults.get(f.key) or "").strip()]
    if missing:
        raise ImportError_("missing_fields", "Champs obligatoires sans colonne ni valeur fixe : " + ", ".join(missing) + ".")


def preview(db: Session, actor: Membership, batch: ImportBatch, mapping: dict, defaults: dict) -> ImportBatch:
    """Contrôle chaque ligne avec les services réels, dans un point de sauvegarde annulé."""
    if batch.status != ImportStatus.DRAFT:
        raise ImportError_("not_draft", "Cet import est déjà confirmé ou annulé.", 409)
    mapping = {k: v for k, v in mapping.items() if v}
    defaults = {k: v for k, v in defaults.items() if str(v or "").strip()}
    _check_mapping(batch, mapping, defaults)
    batch.mapping, batch.defaults = mapping, defaults

    names = _Names(db, actor.project_id)
    already = set(db.scalars(
        select(ImportRow.row_hash).join(ImportBatch)
        .where(ImportBatch.project_id == actor.project_id, ImportRow.status == ImportRowStatus.IMPORTED)
    ).all())
    seen: set[str] = set()

    for row in batch.rows:
        row.errors, row.row_hash = None, None
        try:
            prepared = (_prepare_operation(row, mapping, defaults, names, batch.filename) if batch.kind == ImportKind.OPERATIONS
                        else _prepare_stock(row, mapping, defaults, names))
        except ValueError as e:
            row.status, row.errors = ImportRowStatus.ERROR, [str(e)]
            continue
        row.row_hash = _hash(batch.kind, prepared)
        if row.row_hash in already or row.row_hash in seen:
            row.status = ImportRowStatus.DUPLICATE
            row.errors = ["déjà importée" if row.row_hash in already else "identique à une ligne précédente du fichier"]
            continue
        seen.add(row.row_hash)
        error = _dry_run(db, actor, batch.kind, prepared)
        row.status, row.errors = (ImportRowStatus.ERROR, [error]) if error else (ImportRowStatus.READY, None)
    return batch


def _dry_run(db: Session, actor: Membership, kind: ImportKind, prepared) -> str | None:
    sp = db.begin_nested()
    try:
        if kind == ImportKind.OPERATIONS:
            operations.create(db, actor, prepared)
        else:
            stocks.apply_moves(db, actor.project_id, actor.user_id, [prepared])
        db.flush()
        return None
    except (operations.OperationError, stocks.StockError) as e:
        return e.message
    finally:
        sp.rollback()


@dataclass
class ConfirmResult:
    imported: int
    skipped: int


def confirm(db: Session, actor: Membership, batch: ImportBatch) -> ConfirmResult:
    """Publie toutes les lignes prêtes en une seule transaction (tout ou rien)."""
    if batch.status != ImportStatus.DRAFT:
        raise ImportError_("not_draft", "Cet import est déjà confirmé ou annulé.", 409)
    if not batch.mapping or any(r.status == ImportRowStatus.PENDING for r in batch.rows):
        raise ImportError_("not_previewed", "Lancez d'abord l'aperçu.", 409)
    ready = [r for r in batch.rows if r.status == ImportRowStatus.READY]
    if not ready:
        raise ImportError_("nothing_ready", "Aucune ligne prête à importer.", 409)

    names = _Names(db, actor.project_id)
    try:
        for row in ready:
            if batch.kind == ImportKind.OPERATIONS:
                prepared = _prepare_operation(row, batch.mapping, batch.defaults or {}, names, batch.filename)
                op, _ = operations.create(db, actor, prepared)
                operations.submit(db, actor, op.id, op.version)
                row.entity_id = op.id
            else:
                prepared = _prepare_stock(row, batch.mapping, batch.defaults or {}, names)
                (move,) = stocks.apply_moves(db, actor.project_id, actor.user_id, [prepared])
                db.flush()
                row.entity_id = move.id
            row.status = ImportRowStatus.IMPORTED
    except (ValueError, operations.OperationError, stocks.StockError) as e:
        msg = getattr(e, "message", str(e))
        raise ImportError_("confirm_failed", f"Ligne {row.line_no} : {msg}. Rien n'a été importé ; relancez l'aperçu.", 409) from e

    batch.status = ImportStatus.CONFIRMED
    batch.confirmed_at = datetime.now(UTC)
    audit.record(db, "import.confirmed", project_id=actor.project_id, actor_id=actor.user_id, entity="import_batch", entity_id=batch.id,
                 after={"imported": len(ready), "skipped": batch.row_count - len(ready)})
    return ConfirmResult(imported=len(ready), skipped=batch.row_count - len(ready))


@dataclass
class ValidateResult:
    validated: int
    failed: list[tuple[int, str]]


def validate_all(db: Session, actor: Membership, batch: ImportBatch) -> ValidateResult:
    """Valide par le circuit normal les opérations du lot encore « à valider », par ordre de date."""
    if batch.kind != ImportKind.OPERATIONS or batch.status != ImportStatus.CONFIRMED:
        raise ImportError_("not_validatable", "Seul un import d'opérations confirmé se valide.", 409)
    rows = {r.entity_id: r for r in batch.rows if r.entity_id}
    ops = db.scalars(
        select(Operation).where(Operation.id.in_(rows), Operation.status == OperationStatus.SUBMITTED)
        .order_by(Operation.op_date, Operation.created_at)
    ).all()
    validated, failed = 0, []
    for op in ops:
        sp = db.begin_nested()
        try:
            operations.validate(db, actor, op.id, op.version)
            db.flush()
            sp.commit()
            validated += 1
        except operations.OperationError as e:
            sp.rollback()
            failed.append((rows[op.id].line_no, e.message))
    return ValidateResult(validated=validated, failed=failed)
