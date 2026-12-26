import { htmlLang } from "./config";
import { LOCALE_PREFERENCE_KEY } from "./preference";

export const LOCALE_ENTRY_SCRIPT =
  `try{var h=location.pathname;var z=h==="/zh"||h.indexOf("/zh/")===0||h==="/admin"||h.indexOf("/admin/")===0;document.documentElement.lang=z?${JSON.stringify(htmlLang("zh"))}:${JSON.stringify(htmlLang("en"))};try{var p=localStorage.getItem(${JSON.stringify(LOCALE_PREFERENCE_KEY)});if(p==="zh"&&h==="/"){location.replace("/zh"+location.search+location.hash)}}catch(e){}}catch(e){}`;
