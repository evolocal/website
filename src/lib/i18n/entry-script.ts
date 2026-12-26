export const LOCALE_ENTRY_SCRIPT =
  "try{var p=localStorage.getItem(\"evolocal.locale\");if(p===\"zh\"&&location.pathname===\"/\"){location.replace(\"/zh\"+location.search+location.hash)}}catch(e){}";
