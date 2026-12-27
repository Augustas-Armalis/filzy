const TV = /SMART-?TV|SmartTV|Web0S|webOS\.TV|NetCast|HbbTV|VIDAA|BRAVIA|Android ?TV|Google ?TV|GoogleTV|CrKey|\bAFT[A-Z0-9]{1,6}\b|MiTV|MiBOX|SHIELD Android|Roku|Viera|AppleTV|Opera TV|TV Bro|\bDTV\b|TV Safari/i;
export const looksLikeTv = (agent = "") => (TV.test(agent) || (/Tizen/.test(agent) && !/Mobile|SM-/.test(agent)));
export const tv = typeof navigator !== "undefined" && looksLikeTv(navigator.userAgent);
