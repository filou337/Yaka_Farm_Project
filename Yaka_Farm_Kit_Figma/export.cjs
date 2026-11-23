const fs=require("node:fs");
const {tokens,typography,gaps,radii,components,boards}=require("./design.js");
const {iconPaths}=require("./icones.cjs");
const yakaIcons=fs.existsSync("icones-locales.json")?JSON.parse(fs.readFileSync("icones-locales.json","utf8")):{};
const masters=new Map(components.map(c=>[c.key,c]));
const escape=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const paint=k=>k?tokens[k]:"none";
function svg(node, overrides={}){
 const {type,name,x,y,w,h,fill,stroke,r,children}=node;
 const id=escape(name||node.key);
 if(type==="icon"){
  return '<svg id="'+id+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" viewBox="0 0 24 24">'+iconPaths(yakaIcons[node.key],paint(fill))+'</svg>';
 }
 if(type==="text"){
  const [size,lh,weight]=typography[node.style];
  const family={Boska600:"Boska, Georgia, serif",Gambarino:"Gambarino, Georgia, serif"}[weight]||"Satoshi, DejaVu Sans, Arial, sans-serif";
  const numericWeight={Regular:400,Medium:500,Bold:700,Boska600:600,Gambarino:400}[weight];
  return '<text id="'+id+'" x="'+x+'" y="'+(y+size*.82+(lh-size)/2)+'" fill="'+paint(fill)+'" font-family="'+family+'" font-size="'+size+'" font-weight="'+numericWeight+'">'+escape(overrides[name]??node.value)+'</text>';
 }
 if(type==="instance"){
  return svg({...masters.get(node.key),type:"frame",name:node.key,x,y},node.overrides);
 }
 if(type==="rect")return '<rect id="'+id+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+paint(fill)+'" stroke="'+paint(stroke)+'"/>';
 return '<g id="'+id+'" transform="translate('+x+' '+y+')">'+(fill||stroke?svg({type:"rect",name:"Fond",x:0,y:0,w,h,r:r||0,fill,stroke}):"")+children.map(c=>svg(c,overrides)).join("")+'</g>';
}
function document(board){
 let ix=0;
 const markup=svg(board).replace(/id="([^"]*)"/g,(_,name)=>'id="'+name.replace(/\s+/g,"-")+'-'+(++ix)+'"');
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+board.w+'" height="'+board.h+'" viewBox="0 0 '+board.w+' '+board.h+'"><title>'+escape(board.name)+'</title>'+markup+'</svg>';
}
const filenames=["01_Fondations.svg","02_Composants.svg","03_Tableau_de_bord.svg","04_Saisie_mobile.svg"];
boards.forEach((b,i)=>fs.writeFileSync("Planches/"+filenames[i],document(b)));
fs.writeFileSync("tokens.json",JSON.stringify({color:tokens,typography,fontRoles:{Regular:{family:"Satoshi",weight:400},Medium:{family:"Satoshi",weight:500},Bold:{family:"Satoshi",weight:700},Boska600:{family:"Boska",weight:600},Gambarino:{family:"Gambarino",weight:400}},space:gaps,radius:radii},null,2)+"\n");
const parts=filenames.map((f,i)=>'<section><h2>'+escape(boards[i].name)+'</h2>'+document(boards[i])+'</section>').join("");
fs.writeFileSync("Apercu.html",'<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yaka Farm · Charte graphique</title><style>@import url("https://api.fontshare.com/v2/css?f%5B%5D=boska@1&f%5B%5D=gambarino@400&f%5B%5D=satoshi@400,500,700&display=swap");body{background:#101612;color:#ececec;font:16px system-ui;max-width:1240px;margin:40px auto;padding:0 20px}section>svg{max-width:100%;height:auto;border:1px solid #3B4D40;border-radius:12px}section{margin:40px 0}a{color:#ACD9B6}h1{font-size:42px}p{color:#B7C8BC}</style><h1>Yaka Farm</h1><p>Charte graphique et bibliothèque de composants · Forêt</p><p>Boska Variable 600 pour l’accueil. Gambarino Regular en alternative. Satoshi pour la gestion. Les montants sont des exemples. Icônes Untitled UI Line : '+(Object.keys(yakaIcons).length?'intégrées':'préparer les fichiers avec node preparer-icones.cjs')+'.</p><p><a href="Typographie.png">Comparer les polices</a></p>'+parts+'</html>');
