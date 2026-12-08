const assert = require('node:assert/strict');
const test = require('node:test');
const { convertCodeToFlowchart } = require('../code-to-flowchart.js');

test('converts an if/else function into editable decision branches', () => {
    const chart = convertCodeToFlowchart(`
        int check(int value) {
            if (value > 0) {
                state = READY;
            } else {
                state = ERROR;
            }
            return state;
        }
    `);
    const decision = chart.nodes.find(node => node.type === 'decision');
    const start = chart.nodes.find(node => node.text === 'Start');

    assert.ok(decision);
    assert.match(decision.text, /value > 0/);
    assert.notEqual(decision.yes, decision.no);
    assert.equal(chart.nodes.find(node => node.id === start.next).type, 'decision');
    assert.ok(chart.nodes.some(node => node.text.includes('state = READY')));
    assert.ok(chart.nodes.some(node => node.text.includes('state = ERROR')));
    assert.ok(chart.nodes.some(node => node.text.startsWith('return state')));
});

test('converts loops and switch cases into connected control-flow nodes', () => {
    const chart = convertCodeToFlowchart(`
        void run() {
            for (int i = 0; i < 3; i++) {
                switch (state) {
                    case IDLE:
                        state = RUNNING;
                        break;
                    default:
                        state = STOPPED;
                }
            }
        }
    `);
    const decisions = chart.nodes.filter(node => node.type === 'decision');
    const loop = decisions.find(node => /i < 3/.test(node.text));
    const caseCheck = decisions.find(node => /state == IDLE/.test(node.text));
    const update = chart.nodes.find(node => node.text === 'i++');

    assert.ok(loop);
    assert.ok(caseCheck);
    assert.ok(update);
    assert.equal(update.next, loop.id);
    assert.ok(chart.nodes.some(node => node.text.includes('state = RUNNING')));
    assert.ok(chart.nodes.some(node => node.text.includes('state = STOPPED')));
    assert.equal(chart.nodes.find(node => node.text === 'Start').next, chart.nodes.find(node => node.text.startsWith('int i')).id);
});

test('handles Java-style for-each loops and brace-initialized assignments', () => {
    const chart = convertCodeToFlowchart(`
        void run() {
            int values[] = {1, 2, 3};
            for (String state : states) {
                update(state);
            }
        }
    `);

    assert.ok(chart.nodes.some(node => node.text.includes('int values[] = {1, 2, 3};')));
    assert.ok(chart.nodes.some(node => node.type === 'decision' && /has next String state in states/.test(node.text)));
});

test('converts Java arrow-style switch cases', () => {
    const chart = convertCodeToFlowchart(`
        void run() {
            switch (state) {
                case IDLE, WAITING -> start();
                default -> stop();
            }
        }
    `);

    assert.ok(chart.nodes.some(node => node.type === 'decision' && /state == IDLE/.test(node.text)));
    assert.ok(chart.nodes.some(node => node.type === 'decision' && /state == WAITING/.test(node.text)));
    assert.ok(chart.nodes.some(node => node.text.includes('start()')));
    assert.ok(chart.nodes.some(node => node.text.includes('stop()')));
});

test('groups long straight-line code and rejects oversized input', () => {
    const source = Array.from({ length: 1_000 }, (_, index) => `value${index} = ${index};`).join('\n');
    const chart = convertCodeToFlowchart(source);

    assert.ok(chart.nodes.length < 130);
    assert.throws(() => convertCodeToFlowchart('x'.repeat(1_000_001)), /exceeds 1,000,000 characters/);
});

test('reports malformed conditions instead of producing an incomplete chart', () => {
    assert.throws(() => convertCodeToFlowchart('if (ready { start(); }'), /closing parenthesis/);
});
