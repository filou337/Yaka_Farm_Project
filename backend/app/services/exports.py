"""Écriture des exports en Excel (.xlsx) ou CSV, au format français.

- Montants et quantités : nombres décimaux exacts (Decimal), jamais de flottant.
- Dates : vraies dates Excel au format JJ/MM/AAAA ; en CSV, texte JJ/MM/AAAA.
- CSV : séparateur « ; », virgule décimale, UTF-8 avec BOM (ouverture directe dans Excel en français).
- Injection de formules : un texte qui commence par = + - @ (ou tabulation / retour) est préfixé d'une
  apostrophe, pour qu'Excel ou LibreOffice ne l'exécute jamais comme une formule.
"""

import csv
import io
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CSV_TYPE = "text/csv; charset=utf-8"
DANGEROUS = ("=", "+", "-", "@", "\t", "\r")


@dataclass
class Sheet:
    title: str
    headers: list[str]
    rows: list[list] = field(default_factory=list)


def safe_text(value: str) -> str:
    return "'" + value if value.startswith(DANGEROUS) else value


def _plain(d: Decimal) -> str:
    text = format(d, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def _csv_cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "oui" if value else "non"
    if isinstance(value, Decimal):
        return _plain(value).replace(".", ",")
    if isinstance(value, int):
        return str(value)
    if isinstance(value, datetime):
        return value.strftime("%d/%m/%Y %H:%M")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    return safe_text(str(value))


def to_csv(sheet: Sheet) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    writer.writerow([safe_text(h) for h in sheet.headers])
    for row in sheet.rows:
        writer.writerow([_csv_cell(v) for v in row])
    return buf.getvalue().encode("utf-8-sig")


def to_xlsx(sheets: list[Sheet]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for sheet in sheets:
        ws = wb.create_sheet(sheet.title[:31])
        ws.append([safe_text(h) for h in sheet.headers])
        for cell in ws[1]:
            cell.font = Font(bold=True)
        widths = [len(h) for h in sheet.headers]
        for row in sheet.rows:
            ws.append([_xlsx_value(v) for v in row])
            for i, v in enumerate(row):
                widths[i] = max(widths[i], len(_csv_cell(v)))
        for col in ws.iter_cols(min_row=2):
            for cell in col:
                if isinstance(cell.value, (date, datetime)):
                    cell.number_format = "DD/MM/YYYY HH:MM" if isinstance(cell.value, datetime) else "DD/MM/YYYY"
                elif isinstance(cell.value, str):
                    cell.data_type = "s"  # jamais interprété comme formule
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = min(max(10, w + 2), 50)
        ws.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _xlsx_value(value):
    if isinstance(value, datetime) and value.tzinfo is not None:
        return value.replace(tzinfo=None)  # Excel ne gère pas les fuseaux
    if isinstance(value, bool):
        return "oui" if value else "non"
    if isinstance(value, str):
        return safe_text(value)
    return value
