import assert from 'node:assert/strict';
import test from 'node:test';
import { setUiText } from '../assets/ui-text.js';

test('unchanged text leaves the existing text node untouched', () => {
    let writes = 0;
    const element = { get textContent() { return 'result'; }, set textContent(value) { writes++; } };
    setUiText(element, 'result');
    assert.equal(writes, 0);
});

test('selected live text stays stable until selection clears, while unrelated text updates', () => {
    let selected = true;
    const selection = { get isCollapsed() { return !selected; }, rangeCount: 2,
        getRangeAt(index) { return { intersectsNode: (element) => index === 1 && element === target }; } };
    const document = { getSelection: () => selection };
    const target = { textContent: 'old result', ownerDocument: document };
    const other = { textContent: 'old timer', ownerDocument: document };
    setUiText(target, 'new result');
    setUiText(other, 'new timer');
    assert.equal(target.textContent, 'old result');
    assert.equal(other.textContent, 'new timer');
    selected = false;
    setUiText(target, 'latest result');
    assert.equal(target.textContent, 'latest result');
});
