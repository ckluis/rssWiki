const NAMED: Record<string, string> = {
  lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', zwnj: '', zwj: '',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', times: '×', copy: '©', reg: '®', trade: '™',
  euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', frac12: '½', rarr: '→', larr: '←', amp: '&',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', aring: 'å', atilde: 'ã',
  iacute: 'í', icirc: 'î', iuml: 'ï', oacute: 'ó', ocirc: 'ô', ouml: 'ö', oslash: 'ø', otilde: 'õ', uacute: 'ú', ugrave: 'ù',
  ucirc: 'û', uuml: 'ü', ntilde: 'ñ', ccedil: 'ç', szlig: 'ß', aelig: 'æ', Eacute: 'É', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü',
}

/** Unwraps CDATA and decodes each entity once, so "&amp;lt;" becomes "&lt;". */
export function decodeEntities(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+\d*));/gi, (whole, dec, hex, name) => {
    if (name) return NAMED[name] ?? whole
    let code = dec ? Number(dec) : parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

/** Only http(s) links are ever stored or rendered. */
export function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim())
}
