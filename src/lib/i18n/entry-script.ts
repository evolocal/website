// 语言记忆：仅在访问站点入口 "/" 且用户显式选择过中文时跳转，避免首屏闪烁。
export const LOCALE_ENTRY_SCRIPT =
  "try{var p=localStorage.getItem(\"evolocal.locale\");if(p===\"zh\"&&location.pathname===\"/\"){location.replace(\"/zh\"+location.search+location.hash)}}catch(e){}";
