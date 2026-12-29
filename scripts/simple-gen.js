/* RaadTeacher generator 1.3.13: «توليد بسيط» — نظامي أ ب ج باختياري.
   الورقة فارغة حتى يختار raad النموذج والفصول الداخلة والأنماط ثم يولّد.
   يكتب بمسودة المولّد نفسها (__raadExamDraft) فتبقى ورقة الجواب والنموذجان
   المخلوطان ونموذج التصحيح والطباعة والمشاركة كما هي. لا يمس البنك. */
(function () {
  "use strict";
  if (window.__raadSimpleGen) return;
  window.__raadSimpleGen = true;

  var GRADE_LABEL = {1:"الأول متوسط",2:"الثاني متوسط",3:"الثالث متوسط",4:"الرابع العلمي",5:"الخامس العلمي",6:"السادس العلمي"};
  var WORD = {1:"واحدًا",2:"اثنين",3:"ثلاثة",4:"أربعة",5:"خمسة",6:"ستة",7:"سبعة",8:"ثمانية",9:"تسعة",10:"عشرة"};
  /* الأنماط: kind اسم الفرع، type نوع البنك، instr منطوق الفرع بعدد المطلوب */
  var KINDS = [
    {kind:"تعاريف", type:"تعريف", instr:function(n){return "عرّف ("+WORD[n]+") مما يأتي:";}},
    {kind:"تعاليل", type:"علل", instr:function(n){return "علّل ("+WORD[n]+") مما يأتي:";}},
    {kind:"تعداد", type:"عدد", instr:function(n){return "عدّد ("+WORD[n]+") مما يأتي:";}},
    {kind:"فراغات", type:"فراغ", instr:function(n){return "املأ الفراغات بما يناسبها ("+WORD[n]+") من العبارات الآتية:";}},
    {kind:"مقارنة", type:"قارن", instr:function(n){return n>1?"قارن بين ("+WORD[n]+") مما يأتي:":"قارن بين ما يأتي: (اختر واحدة فقط)";}},
    {kind:"رسم", type:"رسم", instr:function(n){return "ارسم مع التأشير على الأجزاء ("+WORD[n]+") مما يأتي:";}},
    {kind:"موقع ووظيفة", type:"موقع ووظيفة", instr:function(n){return "ما موقع ووظيفة ("+WORD[n]+") مما يأتي؟";}},
    {kind:"وظيفة", type:"وظيفة", instr:function(n){return "ما وظيفة أو أهمية ("+WORD[n]+") مما يأتي؟";}},
    {kind:"موقع", type:"موقع", instr:function(n){return "ما موقع ("+WORD[n]+") مما يأتي؟";}},
    {kind:"مسؤول", type:"مسؤول", instr:function(n){return "مَنِ المسؤول عن ("+WORD[n]+") مما يأتي؟";}},
    {kind:"منشأ", type:"منشأ", instr:function(n){return "ما منشأ ("+WORD[n]+") مما يأتي؟";}},
    {kind:"ميزة", type:"ميزة", instr:function(n){return "ما مميزات ("+WORD[n]+") مما يأتي؟";}},
    {kind:"مجموعة كروموسومية", type:"مجموعة كروموسومية", instr:function(n){return "ما المجموعة الكروموسومية ("+WORD[n]+") مما يأتي؟";}},
    {kind:"نوع النسيج", type:"نوع النسيج", instr:function(n){return "ما نوع النسيج في ("+WORD[n]+") مما يأتي؟";}},
    {kind:"شرح", type:"شرح/توضيح", instr:function(n){return "أجب عن ("+WORD[n]+") مما يأتي:";}},
    {kind:"ماذا يحدث", type:"ماذا يحدث", instr:function(n){return "ماذا يحدث في ("+WORD[n]+") مما يأتي؟";}},
    {kind:"مسألة وراثة", type:"مسألة وراثة", instr:function(n){return "أجب عن ("+WORD[n]+") مما يأتي:";}},
    {kind:"اختيار من متعدد", type:"اختيار من متعدد", instr:function(n){return "اختر الإجابة الصحيحة ("+WORD[n]+") مما يأتي:";}}
  ];
  var PRESETS = {
    quiz:    {label:"كوز", questions:2, required:2, branches:2, total:20,
              types:{"تعاريف":3,"تعاليل":3,"فراغات":3,"تعداد":2}},
    monthly: {label:"شهري", questions:4, required:3, branches:2, total:40,
              types:{"تعاريف":5,"تعاليل":5,"فراغات":5,"تعداد":3,"مقارنة":2,"رسم":2}},
    system:  {label:"نظامي / نصف سنة", questions:6, required:5, branches:2, total:100,
              types:{"تعاريف":6,"تعاليل":5,"فراغات":5,"تعداد":3,"مقارنة":2,"رسم":2,"موقع ووظيفة":5,"مسؤول":5}}
  };
  var SEL_KEY = "raad-simple-gen-v1";
  var state = { grade:6, preset:"system", questions:6, required:5, branches:2, total:100,
                chapters:[], types:{}, topicMode:"all", topic:"",
                difficulty:"all", balance:true, avoidRepeat:true, section:"" };
  var HISTORY_KEY="raad-simple-gen-history-v1", SAVED_KEY="raad-simple-gen-saved-v1";
  function historyIds(){
    try{var h=JSON.parse(localStorage.getItem(HISTORY_KEY)||"{}");
      return Array.isArray(h[state.grade])?h[state.grade]:[];}catch(e){return [];}
  }
  function recordHistory(ids){
    try{var h=JSON.parse(localStorage.getItem(HISTORY_KEY)||"{}");
      var cur=Array.isArray(h[state.grade])?h[state.grade]:[];
      ids.forEach(function(id){if(cur.indexOf(id)<0)cur.push(id);});
      h[state.grade]=cur.slice(-3000);
      localStorage.setItem(HISTORY_KEY,JSON.stringify(h));}catch(e){}
  }
  /* صعوبة تقريبية فقط: البنك كله موسوم «متوسط» رسميًا، فالتقدير من تكرار
     السؤال وزاريًا وطول حله، ويُعرض موسومًا تقريبيًا لا تصنيفًا رسميًا */
  function difficultyOf(q){
    var f=q.freq||1,len=String(q.a||"").length;
    if(f>=3||len<110)return "easy";
    if(f<=1&&len>340)return "hard";
    return "medium";
  }
  var generated = null; // آخر امتحان مولّد هنا {draft} — قبله الورقة فارغة

  function esc(s){return String(s==null?"":s).replace(/[&<>\"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function bank(){var b=window.__BIOLOGY_STANDALONE__;return (b&&Array.isArray(b.questions))?b.questions:[];}
  function usable(q){return !q.excluded&&!q.needsAnswer&&String(q.a||"").trim()&&String(q.q||"").trim();}
  function chaptersOf(grade){
    var seen=[],set={};
    bank().forEach(function(q){if(q.grade===grade&&!set[q.chapter]){set[q.chapter]=1;seen.push(q.chapter);}});
    return seen;
  }
  function topicsOf(grade,chapters){
    var seen=[],set={};
    bank().forEach(function(q){
      if(q.grade===grade&&chapters.indexOf(q.chapter)>=0&&q.topic&&!set[q.topic]){set[q.topic]=1;seen.push(q.topic);}
    });
    return seen;
  }
  var TYPE_ALIASES={"موقع ووظيفة":["موقع ووظيفة","موقع","وظيفة","ما وظيفة"],
                    "وظيفة":["وظيفة","ما وظيفة"]};
  function poolFor(type){
    var topics = topicsOf(state.grade,state.chapters);
    var types = TYPE_ALIASES[type]||[type];
    var seen=state.avoidRepeat?historyIds():[];
    return bank().filter(function(q){
      if(!usable(q)||q.grade!==state.grade||types.indexOf(q.type)<0) return false;
      if(seen.indexOf(q.id)>=0) return false;
      if(state.difficulty!=="all"&&difficultyOf(q)!==state.difficulty) return false;
      if(state.chapters.indexOf(q.chapter)<0) return false;
      if(state.topicMode==="one"&&state.topic&&q.topic!==state.topic) return false;
      if(state.topicMode==="until"&&state.topic){
        var i=topics.indexOf(q.topic), j=topics.indexOf(state.topic);
        if(i<0||i>j) return false;
      }
      return true;
    });
  }
  function shuffle(a){
    a=a.slice();
    for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;}
    return a;
  }
  /* اختيار نقاط نوع واحد موزعة على الفصول الداخلة بالتناوب، بلا تكرار */
  function pick(type,count,used){
    var byCh={};
    shuffle(poolFor(type)).forEach(function(q){
      if(used[q.id])return;
      (byCh[q.chapter]=byCh[q.chapter]||[]).push(q);
    });
    if(!state.balance){
      var flat=[];Object.keys(byCh).forEach(function(c){flat=flat.concat(byCh[c]);});
      return shuffle(flat).slice(0,count).map(function(q){used[q.id]=1;return q;});
    }
    var chs=state.chapters.filter(function(c){return byCh[c]&&byCh[c].length;});
    var out=[],round=0;
    while(out.length<count&&chs.length){
      var progressed=false;
      for(var k=0;k<chs.length&&out.length<count;k++){
        var q=byCh[chs[k]][round];
        if(q){out.push(q);used[q.id]=1;progressed=true;}
      }
      if(!progressed)break;
      round++;
    }
    return out;
  }
  function uid(){return "sg"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
  function itemOf(q,marks){
    return {uid:uid(),bankId:q.id,q:q.q,a:q.a,type:q.type,marks:marks,
            image:q.image||"",imageUrl:q.imageUrl||"",drawingNote:q.drawingNote||"",
            sourceNote:"",chapter:q.chapter};
  }
  /* تقسيم الأنماط المختارة على خانات الفروع (أسئلة × فروع أ ب ج) */
  function branchSpecs(){
    var slots=state.questions*state.branches;
    var chosen=KINDS.filter(function(k){return (state.types[k.kind]||0)>0&&poolFor(k.type).length>0;})
      .map(function(k){return {kind:k,count:Math.min(state.types[k.kind],poolFor(k.type).length),
                               avail:poolFor(k.type).length};});
    /* نقص نمط قليل بالمرحلة يُعوَّض من نمط آخر مختار حتى لا تنقص الورقة */
    var wanted=KINDS.reduce(function(s,k){return s+(state.types[k.kind]||0);},0);
    var have=chosen.reduce(function(s,c){return s+c.count;},0);
    if(have<wanted)state._adjustNote="بعض الأنماط قليلة بالفصول الداخلة فعُوّض نقصها من أنماط أخرى مختارة.";
    while(have<wanted){
      var grow=chosen.filter(function(c){return c.count<c.avail;})
        .sort(function(a,b){return b.avail-a.avail;})[0];
      if(!grow)break;
      grow.count++;have++;
    }
    if(!chosen.length)return [];
    var specs=chosen.map(function(c){return {kind:c.kind,count:c.count};});
    while(specs.length<slots){
      specs.sort(function(a,b){return b.count-a.count;});
      var big=specs[0];
      if(big.count<2)break;
      var half=Math.floor(big.count/2);
      specs[0]={kind:big.kind,count:big.count-half};
      specs.push({kind:big.kind,count:half});
    }
    while(specs.length>slots){
      specs.sort(function(a,b){return a.count-b.count;});
      var small=specs.shift();
      specs[0]={kind:specs[0].kind,count:specs[0].count+small.count};
    }
    /* ترتيب ثابت لطيف: بترتيب قائمة الأنماط */
    var order={};KINDS.forEach(function(k,i){order[k.kind]=i;});
    specs.sort(function(a,b){return order[a.kind.kind]-order[b.kind.kind];});
    return specs;
  }
  function buildExam(){
    if(!state.chapters.length)return {error:"اختر الفصول الداخلة أولًا"};
    if(state.topicMode!=="all"&&!state.topic)return {error:"اختر الموضوع أولًا أو اجعل الموضوع «كل المواضيع»"};
    var specs=branchSpecs();
    if(!specs.length)return {error:"اختر نمطًا واحدًا على الأقل (تعاريف، تعاليل…)"};
    var used={},groups=[],short=[];
    var qMarks=state.total/Math.max(1,Math.min(state.required,state.questions));
    for(var qi=0;qi<state.questions;qi++){
      var branches=[];
      for(var bi=0;bi<state.branches;bi++){
        var spec=specs[qi*state.branches+bi];
        if(!spec)continue;
        var presented=spec.count;
        var required=presented>1?presented-1:1;
        var qs=pick(spec.kind.type,presented,used);
        if(qs.length<presented)short.push(spec.kind.kind+" ("+qs.length+"/"+presented+")");
        if(!qs.length)continue;
        presented=qs.length; required=Math.min(required,presented);
        branches.push({uid:uid(),kind:spec.kind.kind,instruction:spec.kind.instr(required),
                       presented:presented,required:required,marksPerItem:0,
                       items:qs.map(function(q){return itemOf(q,0);})});
      }
      if(!branches.length)continue;
      var weight=branches.reduce(function(s,b){return s+b.required;},0);
      branches.forEach(function(b){
        var branchMarks=qMarks*b.required/weight;
        b.marksPerItem=Math.round(branchMarks/b.required*100)/100;
        b.items.forEach(function(it){it.marks=b.marksPerItem;});
      });
      var flat=[];
      branches.forEach(function(b){b.items.forEach(function(it){flat.push(JSON.parse(JSON.stringify(it)));});});
      groups.push({uid:uid(),instruction:"",items:flat,branches:branches});
    }
    if(!groups.length)return {error:"لا أسئلة متاحة لهذا الاختيار بالبنك — وسّع الفصول أو الأنماط"};
    if(groups.length<state.required){
      var factor=state.required/groups.length;
      groups.forEach(function(g){g.branches.forEach(function(b){
        b.marksPerItem=Math.round(b.marksPerItem*factor*100)/100;
        b.items.forEach(function(it){it.marks=b.marksPerItem;
          g.items.forEach(function(f){if(f.uid===it.uid)f.marks=b.marksPerItem;});});
      });});
      short.push("المتاح كفى "+groups.length+" أسئلة فقط، فصار يُجاب عنها كلها بمجموع "+state.total+" درجة.");
    }
    var prev=(window.__raadExamDraft&&window.__raadExamDraft.draft)||{};
    var draft={examId:null,
      title:"امتحان "+PRESETS[state.preset].label+" — مادة الأحياء",
      grade:state.grade,examType:PRESETS[state.preset].label,
      school:prev.school||"",yearLabel:prev.yearLabel||"2026/2027",
      timeLabel:prev.timeLabel||"ثلاث ساعات",totalMarks:state.total,
      footer:prev.footer||"",
      models:[{name:"أ",groups:groups,answerQuestions:Math.min(state.required,groups.length)}],
      _requiredActual:Math.min(state.required,groups.length),
      activeModel:0};
    if(state._adjustNote){short.push(state._adjustNote);state._adjustNote="";}
    return {draft:draft,short:short};
  }
  function saveSelection(){
    try{localStorage.setItem(SEL_KEY,JSON.stringify({
      grade:state.grade,chapters:state.chapters,types:state.types,
      topicMode:state.topicMode,topic:state.topic}));}catch(e){}
  }
  function loadSelection(){
    try{
      var s=JSON.parse(localStorage.getItem(SEL_KEY)||"null");
      if(s&&s.grade){state.grade=s.grade;
        state.chapters=Array.isArray(s.chapters)?s.chapters.filter(function(c){return typeof c==="string";}):[];
        state.types=(s.types&&typeof s.types==="object"&&!Array.isArray(s.types))?s.types:{};
        state.topicMode=["all","one","until"].indexOf(s.topicMode)>=0?s.topicMode:"all";
        state.topic=typeof s.topic==="string"?s.topic:"";}
    }catch(e){}
  }
  /* بدائل بنفس النمط فقط ومن الفصول الداخلة — للتعديل الضمني */
  function alternatives(item,usedIds){
    var aliasGroup=null;
    Object.keys(TYPE_ALIASES).forEach(function(k){
      if(TYPE_ALIASES[k].indexOf(item.type)>=0)aliasGroup=TYPE_ALIASES[k];});
    var topics=topicsOf(state.grade,state.chapters);
    return shuffle(bank().filter(function(q){
      if(!usable(q)||q.grade!==state.grade||usedIds[q.id])return false;
      if(state.avoidRepeat&&historyIds().indexOf(q.id)>=0)return false;
      if(aliasGroup?aliasGroup.indexOf(q.type)<0:q.type!==item.type)return false;
      if(state.chapters.indexOf(q.chapter)<0)return false;
      if(state.topicMode==="one"&&state.topic&&q.topic!==state.topic)return false;
      if(state.topicMode==="until"&&state.topic){
        var i=topics.indexOf(q.topic),j=topics.indexOf(state.topic);
        if(i<0||i>j)return false;
      }
      return true;
    }));
  }

  var CSS =
    "#rsgOpenBtn{position:fixed;left:10px;bottom:calc(282px + env(safe-area-inset-bottom,0px));z-index:60;background:#14654f;color:#fff;border:0;border-radius:999px;padding:10px 16px;font-size:14px;font-weight:700;cursor:pointer;font-family:Tahoma,'Segoe UI',system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.3)}"+
    "#rsgOverlay{position:fixed;inset:0;z-index:205;background:#eef2f0;overflow:auto;display:none;font-family:Tahoma,'Segoe UI',system-ui,sans-serif;color:#1c2430}"+
    "#rsgOverlay.rsg-open{display:block}"+
    ".rsg-wrap{max-width:820px;margin:0 auto;padding:10px 10px 40px;box-sizing:border-box}"+
    ".rsg-head{position:sticky;top:0;background:#fff;border-bottom:2px solid #14654f;padding:8px 10px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;z-index:5}"+
    ".rsg-head b{font-size:16px;color:#14654f;width:100%}"+
    ".rsg-head button,.rsg-btn{min-height:44px;padding:7px 12px;border-radius:8px;border:1.5px solid #14654f;background:#fff;color:#14654f;font-family:inherit;font-size:14px;cursor:pointer;flex:1 1 auto}"+
    ".rsg-head button.rsg-main,.rsg-btn.rsg-main{background:#14654f;color:#fff;font-weight:700}"+
    ".rsg-card{background:#fff;border:1px solid #d7e0da;border-radius:12px;padding:10px 12px;margin-top:10px}"+
    ".rsg-card h3{margin:0 0 8px;font-size:15px;color:#14654f}"+
    ".rsg-chips{display:flex;flex-wrap:wrap;gap:6px}"+
    ".rsg-chip{min-height:44px;padding:6px 12px;border-radius:999px;border:1.5px solid #b9c8bf;background:#fff;font-family:inherit;font-size:14px;cursor:pointer}"+
    ".rsg-chip.rsg-on{background:#14654f;color:#fff;border-color:#14654f;font-weight:700}"+
    ".rsg-row{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin-top:8px;font-size:14px}"+
    ".rsg-row select,.rsg-row input[type=number]{min-height:44px;padding:6px;border:1px solid #b9c8bf;border-radius:8px;font-family:inherit;font-size:14px}"+
    ".rsg-type{display:flex;align-items:center;gap:6px;border:1px solid #e2e8f0;border-radius:10px;padding:4px 8px;min-height:44px}"+
    ".rsg-type b{min-width:26px;text-align:center}"+
    ".rsg-type button{width:44px;height:44px;border-radius:8px;border:1.5px solid #14654f;background:#fff;color:#14654f;font-size:17px;cursor:pointer}"+
    ".rsg-type.rsg-on{background:#e7f3ee;border-color:#14654f}"+
    ".rsg-empty{border:2px dashed #94a3b8;border-radius:12px;padding:26px 14px;text-align:center;color:#475569;background:#fff;margin-top:10px}"+
    ".rsg-q{background:#fff;border:1px solid #d7e0da;border-radius:12px;padding:10px 12px;margin-top:10px}"+
    ".rsg-q h4{margin:0 0 6px;font-size:15px}"+
    ".rsg-branch{margin-top:8px}"+
    ".rsg-branch>b{color:#14654f}"+
    ".rsg-item{display:block;width:100%;text-align:right;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-top:6px;font-family:inherit;font-size:14px;line-height:1.7;cursor:pointer;box-sizing:border-box}"+
    ".rsg-item small{color:#64748b;display:block}"+
    ".rsg-note{font-size:13px;color:#475569;line-height:1.7}"+
    ".rsg-err{color:#b3261e;font-weight:700}"+
    "#rsgAltModal{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:225;display:none;align-items:flex-start;justify-content:center;padding:18px 10px;overflow:auto}"+
    "#rsgAltModal.rsg-open{display:flex}"+
    ".rsg-altbox{background:#fff;border-radius:14px;max-width:680px;width:100%;padding:16px;box-sizing:border-box}"+
    ".rsg-altbox h2{margin:0 0 6px;font-size:16px;color:#14654f}";

  function $(id){return document.getElementById(id);}
  function applyPreset(name){
    var p=PRESETS[name];state.preset=name;state.questions=p.questions;
    state.required=p.required;state.branches=p.branches;state.total=p.total;
    state.types=JSON.parse(JSON.stringify(p.types));
  }
  function shortageHTML(){
    var warns=[];
    KINDS.forEach(function(k){
      var want=state.types[k.kind]||0;if(!want)return;
      var avail=poolFor(k.type).length;
      if(avail<want)warns.push(k.kind+": مطلوب "+want+" والمتاح "+avail);
    });
    state.chapters.forEach(function(c){
      var n=bank().filter(function(q){return usable(q)&&q.grade===state.grade&&q.chapter===c;}).length;
      if(!n)warns.push("فصل «"+c+"» لا أسئلة متاحة له بهذا الاختيار");
    });
    if(!warns.length)return "";
    return '<p class="rsg-note rsg-err">تنبيه نقص قبل التوليد: '+esc(warns.join("؛ "))+
      ". وسّع الفصول أو قلّل العدد أو أوقف منع التكرار.</p>";
  }
  function savedExams(){
    try{var a=JSON.parse(localStorage.getItem(SAVED_KEY)||"[]");return Array.isArray(a)?a:[];}
    catch(e){return [];}
  }
  function sijilliNames(){
    /* قراءة فقط من بيانات سجلّي على نفس الجهاز/الأصل إن وجدت، بلا أي تعديل */
    try{
      var raw=localStorage.getItem("sijilli-portable-v1");if(!raw)return [];
      var data=JSON.parse(raw),found=null;
      (function walk(x,depth){
        if(found||depth>5||!x||typeof x!=="object")return;
        if(x.classes&&typeof x.classes==="object"&&Array.isArray(x.classes[GRADE_LABEL[state.grade]])){
          found=x.classes[GRADE_LABEL[state.grade]];return;}
        Object.keys(x).forEach(function(k){walk(x[k],depth+1);});
      })(data,0);
      if(!found)return [];
      return found.map(function(st){return st&&typeof st.name==="string"?st.name.trim():"";})
        .filter(Boolean);
    }catch(e){return [];}
  }
  function hashCode(str){
    var h=0;for(var i=0;i<str.length;i++){h=((h<<5)-h+str.charCodeAt(i))|0;}
    return "h"+(h>>>0).toString(36)+":"+str.length;
  }
  function render(){
    var body=$("rsgBody");if(!body)return;
    var chs=chaptersOf(state.grade);
    if(!state._chaptersInit){state._chaptersInit=true;
      state.chapters=state.chapters.filter(function(c){return chs.indexOf(c)>=0;});
      if(!state.chapters.length)state.chapters=chs.slice();}
    if(state.topic&&topicsOf(state.grade,state.chapters).indexOf(state.topic)<0)state.topic="";
    var topics=topicsOf(state.grade,state.chapters);
    var html="";
    html+='<div class="rsg-card"><h3>١) الصف والنموذج</h3><div class="rsg-chips">'+
      Object.keys(GRADE_LABEL).map(function(g){
        return '<button class="rsg-chip'+(+g===state.grade?" rsg-on":"")+'" data-rsg-grade="'+g+'">'+GRADE_LABEL[g]+"</button>";
      }).join("")+'</div><div class="rsg-chips" style="margin-top:8px">'+
      Object.keys(PRESETS).map(function(k){
        return '<button class="rsg-chip'+(k===state.preset?" rsg-on":"")+'" data-rsg-preset="'+k+'">'+PRESETS[k].label+"</button>";
      }).join("")+"</div>"+
      '<div class="rsg-row"><label>الأسئلة <input type="number" id="rsgQuestions" min="1" max="8" value="'+state.questions+'" style="width:64px"></label>'+
      '<label>يُجاب عن <input type="number" id="rsgRequired" min="1" max="8" value="'+state.required+'" style="width:64px"></label>'+
      '<label>الفروع <select id="rsgBranches">'+[1,2,3].map(function(n){
        return '<option value="'+n+'"'+(n===state.branches?" selected":"")+">"+["أ","أ ب","أ ب ج"][n-1]+"</option>";}).join("")+"</select></label>"+
      '<label>الدرجة <input type="number" id="rsgTotal" min="5" max="100" step="5" value="'+state.total+'" style="width:72px"></label></div>'+
      '<p class="rsg-note">'+state.questions+' أسئلة يُجاب عن '+state.required+' فقط (اختياري)، لكل سؤال '+
      ["فرع أ","فرعان أ ب","ثلاثة فروع أ ب ج"][state.branches-1]+'، وكل فرع نقاطه أكثر من المطلوب بواحدة.</p></div>';

    html+='<div class="rsg-card"><h3>٢) الفصول الداخلة</h3><div class="rsg-chips">'+
      chs.map(function(c){
        return '<button class="rsg-chip'+(state.chapters.indexOf(c)>=0?" rsg-on":"")+'" data-rsg-chapter="'+esc(c)+'">'+esc(c)+"</button>";
      }).join("")+'</div><div class="rsg-row">'+
      '<button class="rsg-btn" id="rsgAllCh">كل الفصول</button>'+
      '<label>الموضوع <select id="rsgTopicMode">'+
      '<option value="all"'+(state.topicMode==="all"?" selected":"")+'>كل المواضيع</option>'+
      '<option value="one"'+(state.topicMode==="one"?" selected":"")+'>عزل موضوع واحد</option>'+
      '<option value="until"'+(state.topicMode==="until"?" selected":"")+'>حتى موضوع</option></select></label>'+
      (state.topicMode!=="all"?'<select id="rsgTopic"><option value="">اختر الموضوع…</option>'+
        topics.map(function(t){return '<option'+(t===state.topic?" selected":"")+">"+esc(t)+"</option>";}).join("")+"</select>":"")+
      "</div></div>";

    html+='<div class="rsg-card"><h3>٣) نمط الأسئلة — اختر أكثر من نمط وعدد نقاطه</h3><div class="rsg-chips">'+
      KINDS.map(function(k){
        var avail=poolFor(k.type).length, n=state.types[k.kind]||0;
        if(!avail&&!n)return "";
        return '<span class="rsg-type'+(n?" rsg-on":"")+'">'+k.kind+
          ' <button data-rsg-type-dec="'+k.kind+'" aria-label="إنقاص">−</button><b>'+n+"</b>"+
          '<button data-rsg-type-inc="'+k.kind+'" aria-label="زيادة">+</button>'+
          '<small class="rsg-note">متاح '+avail+"</small></span>";
      }).join("")+"</div>"+
      '<div class="rsg-row"><span>الصعوبة (تقريبية):</span>'+
      [["all","الكل"],["easy","سهل"],["medium","متوسط"],["hard","صعب"]].map(function(d){
        return '<button class="rsg-chip'+(state.difficulty===d[0]?" rsg-on":"")+'" data-rsg-diff="'+d[0]+'">'+d[1]+"</button>";
      }).join("")+"</div>"+
      '<p class="rsg-note">البنك كله موسوم «متوسط» رسميًا؛ السهل/الصعب تقدير من تكرار السؤال وطول حله.</p>'+
      '<div class="rsg-row"><label><input type="checkbox" id="rsgBalance"'+(state.balance?" checked":"")+'> توازن الفصول تلقائيًا</label>'+
      '<label><input type="checkbox" id="rsgAvoid"'+(state.avoidRepeat?" checked":"")+'> منع تكرار أسئلة امتحانات سابقة</label></div>'+
      shortageHTML()+"</div>";

    html+='<div class="rsg-row"><button class="rsg-btn rsg-main" id="rsgGenerate" style="font-size:16px">ولّد الأسئلة</button>'+
      (generated?'<button class="rsg-btn" id="rsgAgain">توليد آخر</button>':"")+"</div>"+
      '<p class="rsg-note rsg-err" id="rsgErr"></p>';

    if(!generated){
      html+='<div class="rsg-empty"><b>الورقة فارغة</b><p>اختر الصف والنموذج والفصول الداخلة والأنماط، ثم اضغط «ولّد الأسئلة».</p></div>';
    }else{
      var groups=generated.draft.models[0].groups;
      var points=0;groups.forEach(function(g){g.branches.forEach(function(b){points+=b.presented;});});
      html+='<p class="rsg-note">وُلّدت '+groups.length+' أسئلة يُجاب عن '+Math.min(state.required,groups.length)+
        ' (نقاطها المعروضة '+points+' نقطة، لا '+points+' سؤالًا). اضغط أي نقطة لتغييرها ببديل من نفس نمطها وفصولها الداخلة، أكثر من مرة وأكثر من سؤال. الحلول جاهزة: «معاينة الحلول» و«تنزيل الحلول» بالأعلى.</p>';
      var dist={};groups.forEach(function(g){g.branches.forEach(function(b){
        b.items.forEach(function(it){dist[it.chapter]=(dist[it.chapter]||0)+1;});});});
      html+='<p class="rsg-note">توزيع النقاط على الفصول: '+
        Object.keys(dist).map(function(c){return esc(c)+" "+dist[c];}).join(" · ")+"</p>";
      groups.forEach(function(g,gi){
        html+='<div class="rsg-q"><h4>س'+(gi+1)+"</h4>";
        g.branches.forEach(function(b,bi){
          html+='<div class="rsg-branch"><b>'+"أ ب ج".split(" ")[bi]+" — "+esc(b.instruction)+"</b>"+
            ' <small class="rsg-note">('+b.marksPerItem+' درجات للنقطة)</small>';
          b.items.forEach(function(it,ii){
            html+='<button class="rsg-item" data-rsg-replace="'+gi+":"+bi+":"+ii+'">'+esc(it.q)+
              "<small>"+esc(it.type)+" · "+esc(it.chapter)+" · اضغط للتغيير بنفس النمط</small></button>";
          });
          html+="</div>";
        });
        html+="</div>";
      });
    }
    var saved=savedExams(),names=sijilliNames();
    html+='<div class="rsg-card"><h3>حفظ ونسخ</h3>'+
      '<div class="rsg-row"><input type="text" id="rsgSaveName" placeholder="اسم الامتحان للحفظ" style="min-height:44px;padding:6px;border:1px solid #b9c8bf;border-radius:8px;font-family:inherit;flex:1">'+
      '<button class="rsg-btn" id="rsgSaveExam">حفظ الامتحان باسم</button></div>'+
      (saved.length?'<div class="rsg-row">'+saved.map(function(sv,i){
        return '<span class="rsg-type">'+esc(sv.name)+
          ' <button class="rsg-btn" data-rsg-restore="'+i+'">استرجاع</button>'+
          ' <button class="rsg-btn" data-rsg-del-saved="'+i+'">حذف</button></span>';
      }).join("")+"</div>":'<p class="rsg-note">لا امتحانات محفوظة بعد.</p>')+
      '<div class="rsg-row"><input type="text" id="rsgSection" placeholder="شعبة ثانية (مثال: ب)" value="'+esc(state.section)+'" style="min-height:44px;padding:6px;border:1px solid #b9c8bf;border-radius:8px;font-family:inherit">'+
      '<button class="rsg-btn" id="rsgCopySection">نسخ لشعبة ثانية بتوليد جديد</button></div>'+
      '<div class="rsg-row"><label>عدد النسخ <input type="number" id="rsgCopies" min="1" max="60" value="'+(names.length||1)+'" style="width:72px;min-height:44px"></label>'+
      '<label><input type="checkbox" id="rsgUseNames"'+(names.length?" checked":" disabled")+'> أسماء الطلاب من سجلّي ('+names.length+')</label>'+
      '<button class="rsg-btn" id="rsgPrintCopies">طباعة نسخ مرقمة</button></div>'+
      (names.length?'<p class="rsg-note">الأسماء تُقرأ من سجلّي على هذا الجهاز فقط ولا تُعدَّل.</p>'
        :'<p class="rsg-note">أسماء سجلّي غير متاحة هنا (بياناته على أصل آخر)، فالنسخ مرقمة وبها سطر اسم فارغ.</p>')+
      '<div class="rsg-row"><button class="rsg-btn" id="rsgQrBtn">QR الحلول للمصحح فقط</button>'+
      '<span class="rsg-note">يُطبع على الورقة، ويفتح الحلول برمزك وعلى جهازك فقط.</span></div>'+
      "</div>";
    body.innerHTML=html;
    wire();
  }
  function generate(){
    state.questions=Math.min(8,Math.max(1,+$("rsgQuestions").value||state.questions));
    state.required=Math.min(state.questions,Math.max(1,+$("rsgRequired").value||state.required));
    state.branches=+$("rsgBranches").value||2;
    state.total=Math.max(5,+$("rsgTotal").value||state.total);
    var res=buildExam();
    if(res.error){$("rsgErr").textContent=res.error;return;}
    generated=res;
    var newIds=[];res.draft.models[0].groups.forEach(function(g){
      g.branches.forEach(function(b){b.items.forEach(function(it){newIds.push(it.bankId);});});});
    recordHistory(newIds);
    if(state.section)res.draft.title+=" — شعبة "+state.section;
    saveSelection();
    if(window.__raadExamDraft&&window.__raadExamDraft.setDraft)
      window.__raadExamDraft.setDraft(res.draft);
    else{try{localStorage.setItem("biology-exam-draft-v1",JSON.stringify(res.draft));}catch(e){}}
    render();
    if(res.short&&res.short.length)
      $("rsgErr").textContent="نقص ببعض الأنماط لقلة المتاح بالفصول الداخلة: "+res.short.join("، ");
  }
  function openAlternatives(gi,bi,ii){
    var group=generated.draft.models[0].groups[gi];
    var item=group.branches[bi].items[ii];
    var used={};
    generated.draft.models[0].groups.forEach(function(g){
      g.branches.forEach(function(b){b.items.forEach(function(it){used[it.bankId]=1;});});
    });
    var list=alternatives(item,used).slice(0,15);
    $("rsgAltBox").innerHTML="<h2>تغيير: "+esc(item.q)+"</h2>"+
      '<p class="rsg-note">بدائل من نفس النمط فقط ('+esc(item.type)+") ومن الفصول الداخلة المختارة. البديل بنفس الموضع والدرجة، والحلول تتحدث معه.</p>"+
      (list.length?list.map(function(q,k){
        return '<button class="rsg-item" data-rsg-alt="'+k+'">'+esc(q.q)+
          "<small>"+esc(q.type)+" · "+esc(q.chapter)+(q.topic?" · "+esc(q.topic):"")+"</small></button>";
      }).join(""):"<p>لا بديل بنفس النمط بالفصول الداخلة — وسّع الفصول.</p>")+
      '<button class="rsg-btn" id="rsgAltClose" style="margin-top:10px">إلغاء</button>';
    $("rsgAltModal").classList.add("rsg-open");
    $("rsgAltClose").onclick=function(){$("rsgAltModal").classList.remove("rsg-open");};
    $("rsgAltBox").querySelectorAll("[data-rsg-alt]").forEach(function(btn){
      btn.onclick=function(){
        var alt=list[+btn.dataset.rsgAlt];
        var fresh=itemOf(alt,item.marks);fresh.uid=item.uid;
        group.branches[bi].items[ii]=fresh;
        var flat=[];group.branches.forEach(function(b){b.items.forEach(function(it){
          flat.push(JSON.parse(JSON.stringify(it)));});});
        group.items=flat;
        if(window.__raadExamDraft&&window.__raadExamDraft.setDraft)
          window.__raadExamDraft.setDraft(JSON.parse(JSON.stringify(generated.draft)));
        else{try{localStorage.setItem("biology-exam-draft-v1",JSON.stringify(generated.draft));}catch(e){}}
        $("rsgAltModal").classList.remove("rsg-open");
        render();
      };
    });
  }
  function solutionsHTML(){
    var groups=generated.draft.models[0].groups;
    var out='<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'+
      "<title>حلول "+esc(generated.draft.title)+"</title><style>"+
      "body{font-family:Tahoma,Arial,sans-serif;line-height:1.9;margin:24px;color:#111}"+
      "h1{font-size:19px}h2{font-size:16px;margin:18px 0 4px}h3{font-size:15px;color:#14654f;margin:12px 0 2px}"+
      ".a{background:#f4f8f6;border-radius:8px;padding:6px 10px;margin:4px 0 10px}"+
      "@media print{body{margin:12mm}}</style></head><body>"+
      "<h1>حلول "+esc(generated.draft.title)+" — "+GRADE_LABEL[state.grade]+
      " (الدرجة "+state.total+")</h1>";
    groups.forEach(function(g,gi){
      out+="<h2>س"+(gi+1)+"</h2>";
      g.branches.forEach(function(b,bi){
        out+="<h3>"+"أ ب ج".split(" ")[bi]+" — "+esc(b.instruction)+"</h3>";
        b.items.forEach(function(it,ii){
          out+="<div><b>"+(ii+1)+". "+esc(it.q)+"</b> ("+it.marks+' درجات)</div><div class="a">'+esc(it.a)+"</div>";
        });
      });
    });
    return out+"</body></html>";
  }
  function needGenerated(){
    if(generated)return true;
    $("rsgErr").textContent="ولّد الأسئلة أولًا — الحلول تجهز معها مباشرة.";
    return false;
  }
  function printCopies(){
    if(!needGenerated())return;
    var count=Math.min(60,Math.max(1,+$("rsgCopies").value||1));
    var names=($("rsgUseNames")&&$("rsgUseNames").checked)?sijilliNames():[];
    var groups=generated.draft.models[0].groups;
    var out='<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'+
      "<title>نسخ مرقمة — "+esc(generated.draft.title)+"</title><style>"+
      "body{font-family:Tahoma,Arial,sans-serif;line-height:1.9;margin:0;color:#111}"+
      ".copy{padding:18mm 14mm;page-break-after:always}.copy:last-child{page-break-after:auto}"+
      "h1{font-size:18px;margin:0 0 4px}h2{font-size:15px;margin:14px 0 2px}"+
      "h3{font-size:14px;color:#14654f;margin:10px 0 2px}.line{border-bottom:1px solid #bbb;height:26px}"+
      ".head{display:flex;justify-content:space-between;border-bottom:2px solid #14654f;padding-bottom:6px}"+
      "</style></head><body>";
    for(var c=0;c<count;c++){
      out+='<div class="copy"><div class="head"><b>'+esc(generated.draft.title)+"</b>"+
        "<span>نسخة رقم "+(c+1)+"</span></div>"+
        "<p>الاسم: <b>"+esc(names[c]||"........................")+"</b>"+
        " &nbsp; الصف: "+GRADE_LABEL[state.grade]+" &nbsp; الدرجة: "+state.total+"</p>";
      groups.forEach(function(g,gi){
        out+="<h2>س"+(gi+1)+"</h2>";
        g.branches.forEach(function(b,bi){
          out+="<h3>"+"أ ب ج".split(" ")[bi]+" — "+esc(b.instruction)+"</h3>";
          shuffle(b.items).forEach(function(it,ii){
            out+="<div>"+(ii+1)+". "+esc(it.q)+"</div>"+
              '<div class="line"></div><div class="line"></div>';
          });
        });
      });
      out+="</div>";
    }
    out+="</body></html>";
    var w=window.open("","_blank");
    if(w){w.document.write(out);w.document.close();w.focus();setTimeout(function(){w.print();},400);}
    else alert("المتصفح منع نافذة الطباعة؛ اسمح بالنوافذ المنبثقة ثم أعد المحاولة.");
  }
  function showSolutionsQR(){
    if(!needGenerated())return;
    var code=window.prompt("عيّن رمزًا لفتح الحلول (للمصحح فقط):","");
    if(!code)return;
    try{
      localStorage.setItem("raad-simple-gen-solutions-v1",JSON.stringify({
        hash:hashCode(code),title:generated.draft.title,grade:state.grade,
        total:state.total,draft:generated.draft,ts:Date.now()}));
    }catch(e){alert("تعذر حفظ الحلول على هذا الجهاز.");return;}
    var url=location.href.split("#")[0]+"#rsg-solutions";
    var qrHtml="";
    try{
      var qr=qrcode(0,"M");qr.addData(url);qr.make();
      qrHtml=qr.createSvgTag({cellSize:6,margin:8,scalable:true});
    }catch(e){qrHtml="<p>"+esc(url)+"</p>";}
    $("rsgAltBox").innerHTML="<h2>QR الحلول للمصحح فقط</h2>"+
      '<div style="text-align:center;max-width:320px;margin:0 auto">'+qrHtml+"</div>"+
      '<p class="rsg-note">اطبعه على ورقتك. يفتح الحلول برمزك وعلى جهازك الذي ولّدت منه فقط؛ '+
      "الطالب بهاتفه لا يجد الحلول ولا يعرف الرمز. حدّه بصراحة: من يملك جهازك ورمزك يقدر يفتحها، "+
      "فلا حماية كاملة بلا خادم.</p>"+
      '<button class="rsg-btn" id="rsgQrPrint">طباعة QR</button> '+
      '<button class="rsg-btn" id="rsgAltClose">إغلاق</button>';
    $("rsgAltModal").classList.add("rsg-open");
    $("rsgAltClose").onclick=function(){$("rsgAltModal").classList.remove("rsg-open");};
    $("rsgQrPrint").onclick=function(){
      var w=window.open("","_blank");
      if(w){w.document.write('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'+
        "<title>QR الحلول</title></head><body style='text-align:center;font-family:Tahoma'>"+
        "<h2>حلول المصحح — "+esc(generated.draft.title)+"</h2>"+qrHtml+"</body></html>");
        w.document.close();w.focus();setTimeout(function(){w.print();},400);}
    };
  }
  function openSolutionsFromQR(){
    if(location.hash!=="#rsg-solutions")return;
    var saved=null;
    try{saved=JSON.parse(localStorage.getItem("raad-simple-gen-solutions-v1")||"null");}catch(e){}
    if(!saved||!saved.draft){
      alert("الحلول غير موجودة على هذا الجهاز. تُفتح على جهاز المصحح الذي ولّد الامتحان فقط.");
      return;
    }
    var code=window.prompt("رمز المصحح لفتح الحلول:","");
    if(!code||hashCode(code)!==saved.hash){alert("الرمز غير صحيح.");return;}
    generated={draft:saved.draft,short:[]};state.grade=saved.grade||state.grade;
    state.total=saved.total||state.total;
    var w=window.open("","_blank");
    if(w){w.document.write(solutionsHTML());w.document.close();}
    else alert("المتصفح منع نافذة الحلول.");
  }
  function wire(){
    document.querySelectorAll("[data-rsg-grade]").forEach(function(b){
      b.onclick=function(){state.grade=+b.dataset.rsgGrade;state.chapters=chaptersOf(state.grade);state.topic="";render();};
    });
    document.querySelectorAll("[data-rsg-preset]").forEach(function(b){
      b.onclick=function(){applyPreset(b.dataset.rsgPreset);render();};
    });
    document.querySelectorAll("[data-rsg-chapter]").forEach(function(b){
      b.onclick=function(){
        var c=b.dataset.rsgChapter,i=state.chapters.indexOf(c);
        if(i>=0)state.chapters.splice(i,1);else state.chapters.push(c);
        render();
      };
    });
    if($("rsgAllCh"))$("rsgAllCh").onclick=function(){state.chapters=chaptersOf(state.grade);render();};
    if($("rsgTopicMode"))$("rsgTopicMode").onchange=function(){state.topicMode=this.value;state.topic="";render();};
    if($("rsgTopic"))$("rsgTopic").onchange=function(){state.topic=this.value;render();};
    document.querySelectorAll("[data-rsg-type-inc]").forEach(function(b){
      b.onclick=function(){var k=b.dataset.rsgTypeInc;state.types[k]=Math.min(10,(state.types[k]||0)+1);render();};
    });
    document.querySelectorAll("[data-rsg-type-dec]").forEach(function(b){
      b.onclick=function(){var k=b.dataset.rsgTypeDec;state.types[k]=Math.max(0,(state.types[k]||0)-1);render();};
    });
    [["rsgQuestions","questions"],["rsgRequired","required"],["rsgBranches","branches"],["rsgTotal","total"]]
    .forEach(function(pair){var el=$(pair[0]);if(el)el.addEventListener("input",function(){
      var v=+el.value;if(v>0)state[pair[1]]=v;});});
    document.querySelectorAll("[data-rsg-diff]").forEach(function(b){
      b.onclick=function(){state.difficulty=b.dataset.rsgDiff;render();};
    });
    if($("rsgBalance"))$("rsgBalance").onchange=function(){state.balance=this.checked;render();};
    if($("rsgAvoid"))$("rsgAvoid").onchange=function(){state.avoidRepeat=this.checked;render();};
    if($("rsgSaveExam"))$("rsgSaveExam").onclick=function(){
      if(!needGenerated())return;
      var name=($("rsgSaveName").value||"").trim()||
        (PRESETS[state.preset].label+" "+GRADE_LABEL[state.grade]+" "+new Date().toLocaleDateString("ar-IQ"));
      var saved=savedExams().filter(function(sv){return sv.name!==name;});
      saved.push({name:name,ts:Date.now(),draft:generated.draft,
        selection:{grade:state.grade,chapters:state.chapters,types:state.types,
          topicMode:state.topicMode,topic:state.topic,preset:state.preset,
          questions:state.questions,required:state.required,branches:state.branches,total:state.total}});
      try{localStorage.setItem(SAVED_KEY,JSON.stringify(saved.slice(-30)));}catch(e){}
      render();$("rsgErr").textContent="حُفظ الامتحان باسم «"+name+"».";
    };
    document.querySelectorAll("[data-rsg-restore]").forEach(function(b){
      b.onclick=function(){
        var sv=savedExams()[+b.dataset.rsgRestore];if(!sv)return;
        generated={draft:JSON.parse(JSON.stringify(sv.draft)),short:[]};
        if(sv.selection){Object.keys(sv.selection).forEach(function(k){state[k]=sv.selection[k];});
          state._chaptersInit=true;}
        if(window.__raadExamDraft&&window.__raadExamDraft.setDraft)
          window.__raadExamDraft.setDraft(JSON.parse(JSON.stringify(generated.draft)));
        render();
      };
    });
    document.querySelectorAll("[data-rsg-del-saved]").forEach(function(b){
      b.onclick=function(){
        var saved=savedExams();saved.splice(+b.dataset.rsgDelSaved,1);
        try{localStorage.setItem(SAVED_KEY,JSON.stringify(saved));}catch(e){}
        render();
      };
    });
    if($("rsgCopySection"))$("rsgCopySection").onclick=function(){
      state.section=($("rsgSection").value||"").trim();
      if(!state.section){$("rsgErr").textContent="اكتب اسم الشعبة الثانية أولًا.";return;}
      generate();
    };
    if($("rsgPrintCopies"))$("rsgPrintCopies").onclick=printCopies;
    if($("rsgQrBtn"))$("rsgQrBtn").onclick=showSolutionsQR;
    if($("rsgGenerate"))$("rsgGenerate").onclick=generate;
    if($("rsgAgain"))$("rsgAgain").onclick=generate;
    document.querySelectorAll("[data-rsg-replace]").forEach(function(b){
      b.onclick=function(){
        var p=b.dataset.rsgReplace.split(":");openAlternatives(+p[0],+p[1],+p[2]);
      };
    });
  }
  function buildUI(){
    var style=document.createElement("style");style.textContent=CSS;
    (document.head||document.documentElement).appendChild(style);
    var openBtn=document.createElement("button");
    openBtn.id="rsgOpenBtn";openBtn.textContent="توليد بسيط";
    openBtn.title="توليد نظامي أ ب ج باختياري: اختر الفصول والأنماط ثم ولّد";
    document.body.appendChild(openBtn);
    var overlay=document.createElement("div");
    overlay.id="rsgOverlay";overlay.setAttribute("dir","rtl");
    overlay.innerHTML='<div class="rsg-wrap"><div class="rsg-head">'+
      "<b>توليد بسيط — نظامي أ ب ج باختياري</b>"+
      '<button id="rsgSolutionsPreview">معاينة الحلول</button>'+
      '<button id="rsgSolutionsDownload">تنزيل الحلول</button>'+
      '<button id="rsgAnswerSheet">ورقة الجواب</button>'+
      '<button id="rsgClose">إغلاق ✕</button></div>'+
      '<div id="rsgBody"></div></div>'+
      '<div id="rsgAltModal"><div class="rsg-altbox" id="rsgAltBox"></div></div>';
    document.body.appendChild(overlay);
    loadSelection();
    setTimeout(openSolutionsFromQR,600);
    if(!Object.keys(state.types).length)applyPreset("system");
    openBtn.onclick=function(){overlay.classList.add("rsg-open");render();};
    $("rsgClose").onclick=function(){overlay.classList.remove("rsg-open");};
    $("rsgAltModal").addEventListener("click",function(e){
      if(e.target.id==="rsgAltModal")e.target.classList.remove("rsg-open");
    });
    $("rsgSolutionsPreview").onclick=function(){
      if(!needGenerated())return;
      var w=window.open("","_blank");
      if(w){w.document.write(solutionsHTML());w.document.close();}
      else alert("المتصفح منع نافذة المعاينة؛ استعمل «تنزيل الحلول».");
    };
    $("rsgSolutionsDownload").onclick=function(){
      if(!needGenerated())return;
      var blob=new Blob([solutionsHTML()],{type:"text/html;charset=utf-8"});
      var a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download="حلول-أحياء-"+GRADE_LABEL[state.grade]+".html";
      a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
    };
    $("rsgAnswerSheet").onclick=function(){
      if(!needGenerated())return;
      overlay.classList.remove("rsg-open");
      var btn=$("rasOpenBtn");if(btn)btn.click();
    };
  }
  if(document.body)buildUI();
  else document.addEventListener("DOMContentLoaded",buildUI);
  window.__raadSimpleGenTest={buildExam:buildExam,state:state,applyPreset:applyPreset,
    chaptersOf:chaptersOf,poolFor:poolFor,alternatives:alternatives,KINDS:KINDS,PRESETS:PRESETS};
})();
