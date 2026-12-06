const fs=require('fs');
const D=require('docx');
const {Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,WidthType,AlignmentType,BorderStyle,ShadingType,Footer,Header,PageNumber,PageBreak}=D;

function build(lang){
const RTL=lang==='ar';
const FONT='Arial', SZ=RTL?22:20; // half-points
const run=(t,o={})=>new TextRun({text:t,font:{ascii:FONT,hAnsi:FONT,cs:FONT},size:o.size||SZ,sizeComplexScript:o.size||SZ,bold:!!o.b,boldComplexScript:!!o.b,rightToLeft:RTL,underline:o.u?{}:undefined,color:o.color});
// parse **bold** markup
const runs=(s,o={})=>s.split(/(\*\*[^*]+\*\*)/).filter(x=>x).map(x=>x.startsWith('**')?run(x.slice(2,-2),{...o,b:true}):run(x,o));
const P=(s,o={})=>new Paragraph({bidirectional:RTL,alignment:o.align||(RTL?AlignmentType.BOTH:AlignmentType.BOTH),spacing:{before:o.before||0,after:o.after===undefined?50:o.after,line:o.line||264},indent:o.indent,keepNext:o.keepNext,keepLines:true,border:o.border,children:runs(s,o)});
const H=(s)=>P(s,{b:true,before:90,after:30,keepNext:true,size:SZ+1});
const CEN=(s,o={})=>P(s,{...o,align:AlignmentType.CENTER});
const L=(s)=>P(s,{indent:RTL?{right:280}:{left:280}});
const thin={style:BorderStyle.SINGLE,size:4,color:'888888'};
const cellB={top:thin,bottom:thin,left:thin,right:thin};
const W=10466-2*1020+0; // A4 width 11906 - margins
const TW=11906-2*1020;
function table(rows,widths,o={}){
  return new Table({width:{size:TW,type:WidthType.DXA},columnWidths:widths,visuallyRightToLeft:RTL,
   rows:rows.map((r,ri)=>new TableRow({cantSplit:true,height:(o.rowH&&ri>0)?{value:o.rowH,rule:'atLeast'}:undefined,children:r.map((c,ci)=>new TableCell({width:{size:widths[ci],type:WidthType.DXA},borders:cellB,
     shading:(o.head&&ri===0)?{type:ShadingType.CLEAR,fill:'E8E8E8',color:'auto'}:undefined,
     margins:{top:60,bottom:60,left:90,right:90},
     children:[P(c,{keepNext:ri<rows.length-1,after:0,align:(o.center||(o.head&&ri===0))?AlignmentType.CENTER:(RTL?AlignmentType.RIGHT:AlignmentType.LEFT),b:o.head&&ri===0})]}))}))});
}
const C=RTL?require('./ar.js'):require('./en.js');
const kids=[];
for(const b of C.body(P,H,CEN,L,table,TW)) kids.push(b);
const footer=new Footer({children:[new Paragraph({bidirectional:RTL,alignment:AlignmentType.CENTER,border:{top:thin},spacing:{before:60},children:[
  run(C.initials,{size:16}), run(RTL?'      صفحة ':'      Page ',{size:16}), new TextRun({children:[PageNumber.CURRENT],size:16,font:FONT}), run(RTL?' من ':' of ',{size:16}), new TextRun({children:[PageNumber.TOTAL_PAGES],size:16,font:FONT})]})]});
return new Document({creator:'Habib Sons Real Estate LLC',title:C.title,styles:{default:{document:{run:{font:FONT,size:SZ}}}},
 sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:850,bottom:850,left:1020,right:1020,footer:400}}},footers:{default:footer},children:kids}]});
}
(async()=>{
 for(const [lang,out] of [['ar',process.argv[2]],['en',process.argv[3]]]){
   fs.writeFileSync(out,await Packer.toBuffer(build(lang)));
 }
})();
