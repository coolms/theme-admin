/** Addresses no link may lead to, by what each is. Every surface that opens or prints a person's link is asked all of them. */
export const REFUSED_ADDRESSES: readonly (readonly [string, string])[] = [
    ['a script', 'javascript:alert(1)'],
    ['mixed case', 'JaVaScRiPt:alert(1)'],
    ['a script behind three slashes', 'javascript:///%0aalert(1)'],
    ['a script behind a port out of range', 'javascript://a:99999/%0aalert(1)'],
    ['the other script', 'vbscript:msgbox(1)'],
    ['data', 'data:text/html,x'],
    ['a file', 'file:///etc/hosts'],
    ['another program', 'ms-word:ofe|u|https://example.test/a.docx'],
];
