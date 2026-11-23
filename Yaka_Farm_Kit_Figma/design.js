const tokens = {
 "surface/canvas":"#171E1A","surface/panel":"#212C25","surface/raised":"#2C3E2D",
 "border/subtle":"#3B4D40","border/control":"#718779","text/main":"#ECECEC","text/muted":"#B7C8BC",
 "action/default":"#ACD9B6","action/hover":"#C4E7CD","action/pressed":"#94C9A2","action/ink":"#17251B",
 "focus/ring":"#D7ED9C","state/success":"#94C9A2","state/warning":"#E9C886","state/error":"#FFB4A9",
 "state/info":"#A8D3ED","chart/in":"#94C9A2","chart/out":"#BC9D60","art/sage":"#7BA785","art/field":"#4C6850"
};
const typography = {
 Display:[56,64,"Bold"], DisplayBoska:[46,54,"Boska600"], DisplayGambarino:[46,54,"Gambarino"], H1:[36,44,"Bold"], H2:[26,34,"Bold"], H3:[20,28,"Bold"],
 Body:[16,24,"Regular"], Label:[14,20,"Medium"], Caption:[12,16,"Medium"], Metric:[32,40,"Bold"]
};
const gaps = [4,8,12,16,24,32,48,64];
const radii = [8,12,16,24,999];
const box = (name,x,y,w,h,fill,r=0,stroke) => ({type:"rect",name,x,y,w,h,fill,r,stroke});
const label = (name,x,y,value,style="Body",fill="text/main") => ({type:"text",name,x,y,value,style,fill});
const line = (name,x,y,w,fill="border/subtle") => box(name,x,y,w,1,fill);
const frame = (name,x,y,w,h,fill,children=[],r=0) => ({type:"frame",name,x,y,w,h,fill,r,children});
const instance = (key,x,y,overrides={}) => ({type:"instance",key,x,y,overrides});
const icon = (key,x,y,w,fill="text/muted") => ({type:"icon",name:"Icône / "+key,key,x,y,w,h:w,fill});
const components = [];
function variant(group, properties, w, h, children, options={}) {
 const key = group + "/" + properties;
 components.push({key,group,properties,w,h,children,...options});
 return key;
}
for (const type of ["Primaire","Secondaire","Discret","Danger"]) {
 for (const state of ["Repos","Survol","Pressé","Focus","Désactivé","Chargement"]) {
  const danger = type==="Danger", primary=type==="Primaire";
  let fill = primary ? "action/default" : type==="Discret" ? null : "surface/raised";
  if(state==="Survol") fill=primary?"action/hover":"art/field";
  if(state==="Pressé") fill=primary?"action/pressed":"surface/panel";
  if(state==="Désactivé") fill="surface/raised";
  const ink = state==="Désactivé"?"text/muted":primary?"action/ink":danger?"state/error":"text/main";
  variant("Action/Bouton", "Type="+type+", État="+state, 178,44, [
    label("Libellé",16,12,state==="Chargement"?"En cours…":danger?"Annuler l’écriture":"Ajouter une opération","Label",ink)
  ],{fill,stroke:state==="Focus"?"focus/ring":type==="Secondaire"?"border/control":undefined,r:8,auto:true});
 }
}
for (const state of ["Vide","Saisi","Focus","Erreur","Désactivé"]) {
 variant("Formulaire/Champ","État="+state,272,88,[
  label("Libellé",0,0,"Montant","Label"),
  box("Contour",0,24,272,44,state==="Désactivé"?"surface/raised":"surface/panel",8,state==="Erreur"?"state/error":state==="Focus"?"focus/ring":"border/control"),
  label("Valeur",12,34,state==="Saisi"?"125 000 XOF":"Saisir un montant","Label",state==="Saisi"?"text/main":"text/muted"),
  label("Aide",0,70,state==="Erreur"?"Le montant doit être positif.":"Devise d’origine conservée.","Caption",state==="Erreur"?"state/error":"text/muted")
 ]);
}
for (const [state,value,color,glyph] of [
 ["Connecté","Connecté","state/success","Wifi"],["Hors ligne","Hors ligne","state/warning","WifiOff"],
 ["À synchroniser","À synchroniser","state/info","RefreshCw01"],["Conflit","Conflit à résoudre","state/error","AlertCircle"],
 ["Brouillon","Brouillon","text/muted","MinusCircle"],["À valider","À valider","state/warning","Clock"],
 ["Validé","Validé","state/success","CheckCircle"],["Refusé","Refusé","state/error","XCircle"],
 ["Vérification requise","Vérification requise","state/warning","AlertCircle"]
]) variant("Retour/Statut","État="+state,160,32,[icon(glyph,10,8,16,color),label("Libellé",32,8,value,"Caption",color)],{fill:"surface/raised",r:16});
const destinations = [["Vue d’ensemble","Grid01"],["Opérations","Receipt"],["Stocks","Package"],
 ["Investissements","TrendUp01"],["Imports","UploadCloud01"],["Autorisations","ShieldTick"]];
const navKey = (name,state) => "Destination="+name+", État="+state;
for (const [name,glyph] of destinations) for (const state of ["Repos","Actif","Focus"]) variant("Navigation/Lien",navKey(name,state),176,44,[
 icon(glyph,8,10,24,state==="Actif"?"action/default":"text/muted"),
 label("Libellé",39,12,name,"Label")
],{fill:state==="Actif"?"surface/raised":null,stroke:state==="Focus"?"focus/ring":undefined,r:8});
variant("Action/Nouvelle opération","Format=Bureau",178,44,[
 icon("Plus",10,12,20,"action/ink"),label("Libellé",36,12,"Nouvelle opération","Label","action/ink")
],{fill:"action/default",r:8});
variant("Filtres/Devise","État=Repos",178,44,[
 label("Libellé",16,12,"Devise · EUR","Label"),icon("ChevronDown",145,12,20,"text/main")
],{fill:"surface/raised",stroke:"border/control",r:8});

const primary="Action/Bouton/Type=Primaire, État=Repos";
const secondary="Action/Bouton/Type=Secondaire, État=Repos";
const connected="Retour/Statut/État=Connecté";
const offline="Retour/Statut/État=Hors ligne";
variant("Navigation/Barre outils","Format=Bureau",1120,64,[
 label("Marque",20,18,"yaka farm","H3","action/default"),label("Fil d’Ariane",176,22,"Gestion  /  Vue d’ensemble","Label","text/muted"),
 instance(connected,576,16),instance("Filtres/Devise/État=Repos",748,10),instance("Action/Nouvelle opération/Format=Bureau",934,10)
],{fill:"surface/panel",r:12});
variant("Navigation/Barre outils","Format=Mobile",390,60,[
 label("Marque",16,16,"yaka farm","H3","action/default"),instance(offline,212,14),icon("Menu01",166,18,24,"text/main")
],{fill:"surface/panel",r:12});
variant("Navigation/Latérale","Format=Bureau",200,510,[
 label("Section",12,12,"ESPACE DE GESTION","Caption","text/muted"),
 ...destinations.map(([name],i)=>instance("Navigation/Lien/"+navKey(name,i===0?"Actif":"Repos"),12,40+i*48)),
 line("Séparation",12,356,176),label("Profil",16,372,"Jordan · Administrateur","Label","text/muted")
],{fill:"surface/panel",r:12});
variant("Navigation/Barre basse","Format=Mobile",358,56,[
 ...[["Accueil","Home01"],["Opérations","Receipt"],["Stocks","Package"],["Plus","DotsHorizontal"]].flatMap(([name,glyph],i)=>{
  const ink=i===0?"action/default":"text/muted";
  return [icon(glyph,32+i*90,4,24,ink),label("Onglet "+name,[23,105,205,301][i],32,name,"Caption",ink)];
 })
],{fill:"surface/panel",r:12});
variant("Filtres/Période","État=Repos",210,44,[label("Libellé",12,12,"30 derniers jours","Label"),icon("ChevronDown",178,12,20,"text/main")],{fill:"surface/raised",r:8});
variant("Données/Carte KPI","État=Repos",248,112,[
 label("Indicateur",16,12,"Trésorerie disponible","Label","text/muted"),label("Valeur",16,35,"8 600 €","Metric"),label("Détail",16,82,"Voir les mouvements →","Caption","action/default")
],{fill:"surface/panel",r:12,stroke:"border/subtle"});
variant("Données/Ligne","État=Repos",616,52,[
 label("Opération",12,16,"Récolte et vente","Label"),label("Activité",224,16,"Maraîchage","Label","text/muted"),
 label("Montant",392,16,"+ 125 000 XOF","Label","state/success"),icon("CheckCircle",526,16,16,"state/success"),label("Statut",548,16,"Validé","Caption","state/success"),
 line("Séparateur",0,51,616)
],{fill:"surface/panel"});
variant("Retour/Bannière","État=Hors ligne",358,76,[
 icon("WifiOff",12,10,20,"state/warning"),label("Titre",40,9,"Hors ligne · 1 saisie sur cet appareil","Label","state/warning"),
 label("Détail",12,35,"Dernière synchronisation : 10 h 42","Caption","text/muted")
],{fill:"surface/raised",r:12,stroke:"state/warning"});
variant("Retour/Bannière","État=Conflit",358,76,[
 icon("AlertCircle",12,10,20,"state/error"),label("Titre",40,9,"Conflit · l’opération a changé","Label","state/error"),
 label("Détail",12,35,"Comparer les deux versions","Caption","text/muted")
],{fill:"surface/raised",r:12,stroke:"state/error"});
variant("Formulaire/Import","État=Contrôle",440,124,[
 label("Titre",16,12,"Import Excel / CSV","H3"),label("Détail",16,48,"24 lignes prêtes · 2 doublons à arbitrer","Label","state/warning"),
 instance(secondary,16,72,{Libellé:"Vérifier les lignes"})
],{fill:"surface/panel",r:12});
variant("Retour/Modal","État=Confirmation",480,150,[
 label("Titre",16,12,"Valider l’opération","H3"),label("Détail",16,48,"Le règlement intégral sera enregistré.","Body","text/muted"),
 instance(secondary,16,88,{Libellé:"Retour"}),instance(primary,204,88,{Libellé:"Confirmer"})
],{fill:"surface/panel",r:16,stroke:"border/control"});
variant("Retour/Vide","État=Sans données",390,114,[
 label("Titre",16,16,"Aucune opération sur cette période","Label"),
 label("Détail",16,44,"Choisissez une autre période pour voir vos données.","Caption","text/muted")
],{fill:"surface/panel",r:12,stroke:"border/subtle"});

const boards = [];
function board(name,w,h,children){boards.push(frame(name,0,0,w,h,"surface/canvas",children));}
const header=(section,title,description)=>[
 label("Rubrique",40,30,section,"Caption","action/default"),label("Titre",40,56,title,"H1"),label("Description",40,110,description,"Body","text/muted")
];
board("01 — Fondations",1120,1000,[
 ...header("YAKA FARM / CHARTE","Fondations","Une interface agricole sobre, lisible sur le terrain et au bureau."),
 ...Object.entries(tokens).map(([key,value],i)=> {
  const x=40+i%5*208,y=180+Math.floor(i/5)*106;
  return frame("Couleur / "+key,x,y,192,96,"surface/panel",[
   box("Échantillon",8,8,176,34,key,8,"border/subtle"),label("Nom",9,48,key,"Caption"),label("Code HEX",9,67,value,"Caption","text/muted")
  ],8);
 }),
 label("Titre typo",40,644,"Typographie · Titres d’accueil","H2"),
 label("Boska / Légende",42,690,"CHOIX PRINCIPAL  ·  BOSKA VARIABLE 600","Caption","action/default"),
 label("Boska / Titre",40,716,"La terre. Les chiffres.","DisplayBoska"),
 label("Gambarino / Légende",574,690,"ALTERNATIVE  ·  GAMBARINO REGULAR","Caption","action/default"),
 label("Gambarino / Titre",572,716,"La terre. Les chiffres.","DisplayGambarino"),
 label("Corps",42,775,"Pilotage financier des activités agricoles.","Body","text/muted"),
 label("Montant",42,819,"125 000 XOF  ·  1 250,00 €","Metric"),
 label("Règles",42,887,"Espacement 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64  ·  Rayons 8 / 12 / 16 / 24","Label","text/muted"),
 label("Calques",42,923,"Structure des écrans : Navigation → En-tête → Filtres → Contenu → Retours","Label","text/muted")
]);
const catalog=[...header("YAKA FARM / BIBLIOTHÈQUE","Composants et états","Variantes de saisie, navigation, données et retours d’état.")];
let cy=166;
for(const group of [...new Set(components.map(c=>c.group))]){
 const items=components.filter(c=>c.group===group);
 catalog.push(label("Catégorie "+group,40,cy,group,"H3","action/default"));cy+=40;
 let cx=40,row=0;
 for(const c of items){
  if(cx+c.w>1120 && cx>40){cx=40;cy+=row+38;row=0;}
  catalog.push(instance(c.key,cx,cy));
  catalog.push(label("Variante",cx,cy+c.h+5,c.properties.replace("Type=","").replace("État=","").replace("Format=",""),"Caption","text/muted"));
  cx+=c.w+24;row=Math.max(row,c.h);
 }
 cy+=row+60;
}
board("02 — Composants",1160,cy,catalog);
board("03 — Tableau de bord bureau",1200,810,[
 instance("Navigation/Barre outils/Format=Bureau",40,32),instance("Navigation/Latérale/Format=Bureau",40,116),
 frame("Contenu / Tableau de bord",264,116,896,656,null,[
  label("Titre",0,0,"Vue d’ensemble","H1"),label("Périmètre",0,52,"Toutes les activités · situation au 23 novembre","Label","text/muted"),
  frame("Filtres",0,87,600,44,null,[instance("Filtres/Période/État=Repos",0,0),instance(secondary,222,0,{Libellé:"Toutes les activités"})]),
  frame("Synthèse",0,155,800,112,null,[
   instance("Données/Carte KPI/État=Repos",0,0),
   instance("Données/Carte KPI/État=Repos",264,0,{Indicateur:"Apports reçus",Valeur:"5 000 €",Détail:"Voir les contributeurs →"}),
   instance("Données/Carte KPI/État=Repos",528,0,{Indicateur:"Ventes au comptant",Valeur:"4 200 €",Détail:"Voir les ventes →"})
  ]),
  frame("Graphique / Flux de trésorerie",0,285,776,174,"surface/panel",[
   label("Titre",16,12,"Flux de trésorerie","H3"),label("Légende",16,43,"● Encaissements    ■ Décaissements · EUR","Caption","text/muted"),
   ...[65,31,80,48,53,28,91,49,74,32].map((h,i)=>box("Barre "+i,30+Math.floor(i/2)*144+(i%2)*28,139-Math.round(h*.8),20,Math.round(h*.8),i%2?"chart/out":"chart/in",3)),
   line("Base",16,139,748),
   ...["26 oct.","2 nov.","9 nov.","16 nov.","23 nov."].map((t,i)=>label("Date "+t,29+i*144,145,t,"Caption","text/muted"))
  ],12),
  frame("Opérations récentes",0,480,776,142,"surface/panel",[
   label("Titre",16,12,"Opérations récentes","H3"),
   instance("Données/Ligne/État=Repos",12,48)
  ],12)
 ])
]);
board("04 — Saisie mobile et hors ligne",390,828,[
 instance("Navigation/Barre outils/Format=Mobile",0,0),instance("Retour/Bannière/État=Hors ligne",16,76),
 frame("Contenu / Nouvelle dépense",16,176,358,544,null,[
  label("Titre",0,0,"Nouvelle dépense","H2"),label("Contexte",0,42,"Achat au comptant","Label","text/muted"),
  instance("Formulaire/Champ/État=Saisi",0,86),
  instance("Formulaire/Champ/État=Vide",0,186,{Libellé:"Catégorie",Valeur:"Choisir une catégorie",Aide:"Exemple : semences ou outillage."}),
  instance("Formulaire/Champ/État=Vide",0,286,{Libellé:"Justificatif",Valeur:"Ajouter une pièce",Aide:"Facultatif."}),
  instance(primary,0,402,{Libellé:"Enregistrer"}),label("Confirmation",0,466,"La saisie est conservée sur cet appareil.","Caption","text/muted")
 ]),
 instance("Navigation/Barre basse/Format=Mobile",16,754)
]);
const design={tokens,typography,gaps,radii,components,boards};
if(typeof module!=="undefined") module.exports=design;
