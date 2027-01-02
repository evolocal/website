import { htmlLang } from "./config";
import { LOCALE_PREFERENCE_KEY } from "./preference";
import { NON_LOCALIZED_PREFIXES } from "./routing";

export const LOCALE_ENTRY_SCRIPT =
  `try{var h=location.pathname||"/";var s=location.search||"";var hash=location.hash||"";var isZh=h==="/zh"||h.indexOf("/zh/")===0;var z=isZh||h==="/admin"||h.indexOf("/admin/")===0;document.documentElement.lang=z?${JSON.stringify(htmlLang("zh"))}:${JSON.stringify(htmlLang("en"))};var skip=${JSON.stringify(NON_LOCALIZED_PREFIXES)};var base=isZh?(h==="/zh"?"/":h.slice(3)):h;var blocked=base.indexOf("//")===0||/\\.(?:xml|json|txt|md)$/i.test(base);for(var i=0;!blocked&&i<skip.length;i++){if(base===skip[i]||base.indexOf(skip[i]+"/")===0)blocked=true}if(!blocked){var lm=s.match(/(?:^|[?&])lang=([^&]*)/i);var lg=lm?decodeURIComponent(lm[1]).trim().toLowerCase():"";if(lg==="en"){if(isZh)location.replace(base+s+hash)}else if(lg==="zh"||lg==="zh-cn"){if(!isZh)location.replace((base==="/"?"/zh":"/zh"+base)+s+hash)}else{try{var p=localStorage.getItem(${JSON.stringify(LOCALE_PREFERENCE_KEY)});if(p==="zh"&&!isZh){location.replace((base==="/"?"/zh":"/zh"+base)+s+hash)}}catch(e){}}}}catch(e){}`;
