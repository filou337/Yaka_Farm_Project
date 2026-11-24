const fs=require("node:fs");
const makeDesign=require("./design.js");
function exportTheme(theme,directory){
const {tokens,typography,gaps,radii,components,boards,textureLevels,label}=makeDesign(theme);
const {iconPaths}=require("./icones.cjs");
const yakaIcons=fs.existsSync("icones-locales.json")?JSON.parse(fs.readFileSync("icones-locales.json","utf8")):{};
const grainImage="data:image/png;base64,"+fs.readFileSync("Textures/Grain_papier.png").toString("base64");
const masters=new Map(components.map(c=>[c.key,c]));
const escape=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const paint=k=>k?tokens[k]:"none";
function svg(node, overrides={}, grainId){
 const {type,name,x,y,w,h,fill,stroke,r,children}=node;
 const id=escape(name||node.key);
 if(type==="shape")return '<path id="'+id+'" d="'+escape(node.path)+'" fill="'+paint(fill)+'"/>';
 if(type==="texture"){
  return '<rect id="'+id+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+
   '" fill="url(#'+grainId+')" opacity="'+textureLevels[node.level]+'"/>';
 }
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
  return svg({...masters.get(node.key),type:"frame",name:node.key,x,y},node.overrides,grainId);
 }
 if(type==="rect")return '<rect id="'+id+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+paint(fill)+'" stroke="'+paint(stroke)+'"/>';
 return '<g id="'+id+'" transform="translate('+x+' '+y+')">'+(fill||stroke?svg({type:"rect",name:"Fond",x:0,y:0,w,h,r:r||0,fill,stroke}):"")+children.map(c=>svg(c,overrides,grainId)).join("")+'</g>';
}
function document(board,index){
 let ix=0;
 const grainId="grain-"+theme+"-"+index;
 const markup=svg(board,{},grainId).replace(/id="([^"]*)"/g,(_,name)=>'id="'+name.replace(/\s+/g,"-")+'-'+(++ix)+'"');
 return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+board.w+'" height="'+board.h+'" viewBox="0 0 '+board.w+' '+board.h+'"><title>'+escape(board.name)+'</title><defs><pattern id="'+grainId+
  '" width="256" height="256" patternUnits="userSpaceOnUse"><image width="256" height="256" xlink:href="'+grainImage+
  '"/></pattern></defs>'+markup+'</svg>';
}
const filenames=["01_Fondations.svg","02_Composants.svg","03_Tableau_de_bord.svg","04_Saisie_mobile.svg","05_Accueil.svg","06_Connexion.svg"];
fs.mkdirSync(directory,{recursive:true});
boards.forEach((b,i)=>fs.writeFileSync(directory+"/"+filenames[i],document(b,i)));
fs.writeFileSync(theme==="nuit"?"tokens.json":"tokens.jour.json",JSON.stringify({theme,label,color:tokens,typography,fontRoles:{Regular:{family:"Satoshi",weight:400},Medium:{family:"Satoshi",weight:500},Bold:{family:"Satoshi",weight:700},Boska600:{family:"Boska",weight:600},Gambarino:{family:"Gambarino",weight:400}},space:gaps,radius:radii,texture:{asset:"Textures/Grain_papier.png",tileSize:256,opacity:textureLevels}},null,2)+"\n");
const parts=filenames.map((f,i)=>'<section><h2>'+escape(boards[i].name)+'</h2>'+document(boards[i],i)+'</section>').join("");
fs.writeFileSync(theme==="nuit"?"Apercu.html":"Apercu_Jour.html",'<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yaka Farm · Charte graphique</title><style>@import url("https://api.fontshare.com/v2/css?f%5B%5D=boska@1&f%5B%5D=gambarino@400&f%5B%5D=satoshi@400,500,700&display=swap");body{background:'+tokens["surface/canvas"]+';color:'+tokens["text/main"]+';font:16px system-ui;max-width:1240px;margin:40px auto;padding:0 20px}section>svg{max-width:100%;height:auto;border:1px solid '+tokens["border/subtle"]+';border-radius:12px}section{margin:40px 0}a{color:'+tokens["text/accent"]+'}h1{font-size:42px}p{color:'+tokens["text/muted"]+'}</style><h1>Yaka Farm</h1><p>Charte graphique et bibliothèque de composants · '+escape(label)+'</p><p>Boska Variable 600 pour l’accueil. Gambarino Regular en alternative. Satoshi pour la gestion. Les montants sont des exemples. Icônes Untitled UI Line : '+(Object.keys(yakaIcons).length?'intégrées':'préparer les fichiers avec node preparer-icones.cjs')+'.</p><p><a href="'+(theme==="nuit"?"Apercu_Jour.html":"Apercu.html")+'">'+(theme==="nuit"?"Voir le kit Jour":"Voir le kit Nuit")+'</a> · <a href="Typographie.png">Comparer les polices</a> · <a href="Textures/Grain_papier.png">Grain papier</a> · <a href="Apercu_Jour_Nuit.png">Comparatif Jour et Nuit</a></p>'+parts+'</html>');
}
exportTheme("nuit","Planches");
exportTheme("jour","Planches_Jour");
