/** Keep text nodes stable and defer live changes while the user selects text for copying. */
export function setUiText(element, value) {
    const text = String(value);
    if (element.textContent === text) return;
    const document = element.ownerDocument || globalThis.document;
    const selection = document?.getSelection?.();
    if (selection && !selection.isCollapsed) {
        for (let i = 0; i < selection.rangeCount; i++) {
            if (selection.getRangeAt(i).intersectsNode(element)) return;
        }
    }
    element.textContent = text;
}
