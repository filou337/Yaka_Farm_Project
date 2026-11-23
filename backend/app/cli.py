"""Initialisation du projet et de l'administrateur principal.

Usage : python -m app.cli bootstrap --email jordan@exemple.fr --name "Jordan"
Le mot de passe est demandé de façon masquée.
"""

import argparse
import getpass
import sys

from app.db import SessionLocal
from app.services import accounts


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="cmd", required=True)
    boot = sub.add_parser("bootstrap", help="Créer le projet et l'administrateur principal")
    boot.add_argument("--project", default="Yaka Farm")
    boot.add_argument("--email", required=True)
    boot.add_argument("--name", required=True)
    args = parser.parse_args()

    password = getpass.getpass("Mot de passe de l'administrateur principal : ")
    if password != getpass.getpass("Confirmer : "):
        sys.exit("Les mots de passe ne correspondent pas.")
    with SessionLocal() as db:
        try:
            accounts.bootstrap(db, project_name=args.project, email=args.email, display_name=args.name, password=password)
        except accounts.AccountError as err:
            sys.exit(err.message)
        db.commit()
    print(f"Projet « {args.project} » créé. Administrateur principal : {args.email}")


if __name__ == "__main__":
    main()
