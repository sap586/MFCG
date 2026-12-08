const MAX_SOURCE_LENGTH = 1_000_000;
const MAX_TOKEN_COUNT = 250_000;
const MAX_NODE_COUNT = 1_500;

function tokenize(source) {
    const tokens = [];
    let index = 0;
    while (index < source.length) {
        const character = source[index];
        if (/\s/.test(character)) {
            index += 1;
            continue;
        }
        if (character === '#' && (index === 0 || source[index - 1] === '\n')) {
            while (index < source.length && source[index] !== '\n') index += 1;
            continue;
        }
        if (source.startsWith('//', index)) {
            while (index < source.length && source[index] !== '\n') index += 1;
            continue;
        }
        if (source.startsWith('/*', index)) {
            const end = source.indexOf('*/', index + 2);
            if (end === -1) throw new Error('The code has an unterminated block comment.');
            index = end + 2;
            continue;
        }
        if (character === '"' || character === "'" || character === '`') {
            const quote = character;
            const start = index++;
            while (index < source.length) {
                if (source[index] === '\\') {
                    index += 2;
                } else if (source[index++] === quote) {
                    break;
                }
            }
            if (source[index - 1] !== quote) throw new Error('The code has an unterminated string or character literal.');
            tokens.push(source.slice(start, index));
        } else if (/[A-Za-z_$]/.test(character)) {
            const start = index++;
            while (index < source.length && /[\w$]/.test(source[index])) index += 1;
            tokens.push(source.slice(start, index));
        } else if (/\d/.test(character)) {
            const start = index++;
            while (index < source.length && /[\w.]/.test(source[index])) index += 1;
            tokens.push(source.slice(start, index));
        } else {
            const operator = ['===', '!==', '...', '->*', '<<=', '>>=', '==', '!=', '<=', '>=', '&&', '||',
                '++', '--', '+=', '-=', '*=', '/=', '%=', '->', '::', '<<', '>>', '=>', '&=', '|=', '^=']
                .find(candidate => source.startsWith(candidate, index));
            if (operator) {
                tokens.push(operator);
                index += operator.length;
            } else {
                tokens.push(character);
                index += 1;
            }
        }
        if (tokens.length > MAX_TOKEN_COUNT) {
            throw new Error('This source contains too many tokens to convert in the browser. Try a smaller function.');
        }
    }
    return tokens;
}

function formatTokens(tokens) {
    return tokens.join(' ')
        .replace(/\s+([;,)\]}.:])/g, '$1')
        .replace(/\s+\[/g, '[')
        .replace(/([(.[{:])\s+/g, '$1')
        .replace(/\s+(\+\+|--)/g, '$1')
        .trim();
}

class CodeParser {
    constructor(tokens) {
        this.tokens = tokens;
        this.index = 0;
    }

    peek(offset = 0) {
        return this.tokens[this.index + offset];
    }

    expect(token) {
        if (this.peek() !== token) throw new Error(`Expected "${token}" near "${this.peek() || 'end of code'}".`);
        this.index += 1;
    }

    readParenthesized() {
        this.expect('(');
        const content = [];
        let depth = 1;
        while (this.index < this.tokens.length && depth > 0) {
            const token = this.tokens[this.index++];
            if (token === '(') depth += 1;
            if (token === ')') depth -= 1;
            if (depth > 0) content.push(token);
        }
        if (depth !== 0) throw new Error('A condition is missing its closing parenthesis.');
        return content;
    }

    parseAll() {
        const statements = [];
        while (this.index < this.tokens.length) {
            const previousIndex = this.index;
            statements.push(this.parseStatement());
            if (this.index <= previousIndex) throw new Error('Could not parse the code near the beginning of a statement.');
        }
        return { kind: 'block', statements };
    }

    parseBlock() {
        this.expect('{');
        const statements = [];
        while (this.index < this.tokens.length && this.peek() !== '}') {
            if (this.peek() === 'case' || this.peek() === 'default') {
                throw new Error('A case label must be inside a switch statement.');
            }
            statements.push(this.parseStatement());
        }
        this.expect('}');
        return { kind: 'block', statements };
    }

    parseBody() {
        return this.peek() === '{' ? this.parseBlock() : this.parseStatement();
    }

    parseStatement() {
        const token = this.peek();
        if (token === '{') return this.parseBlock();
        if (token === 'if') {
            this.index += 1;
            const condition = formatTokens(this.readParenthesized());
            const yes = this.parseBody();
            const no = this.peek() === 'else' ? (this.index += 1, this.parseBody()) : null;
            return { kind: 'if', condition: condition || 'condition', yes, no };
        }
        if (token === 'while' || token === 'for') {
            this.index += 1;
            const header = this.readParenthesized();
            const body = this.parseBody();
            if (token === 'while') return { kind: 'while', condition: formatTokens(header) || 'condition', body };
            const parts = [];
            let part = [];
            let depth = 0;
            for (const item of header) {
                if (item === ';' && depth === 0 && parts.length < 2) {
                    parts.push(part);
                    part = [];
                } else {
                    if (item === '(' || item === '[') depth += 1;
                    if (item === ')' || item === ']') depth -= 1;
                    part.push(item);
                }
            }
            parts.push(part);
            if (parts.length === 1 && header.includes(':')) {
                const separator = header.indexOf(':');
                return {
                    kind: 'for',
                    init: '',
                    condition: `has next ${formatTokens(header.slice(0, separator))} in ${formatTokens(header.slice(separator + 1))}`,
                    update: '',
                    body
                };
            }
            return {
                kind: 'for',
                init: formatTokens(parts[0] || []),
                condition: formatTokens(parts[1] || []) || 'true',
                update: formatTokens(parts[2] || []),
                body
            };
        }
        if (token === 'do') {
            this.index += 1;
            const body = this.parseBody();
            if (this.peek() !== 'while') throw new Error('A do loop must be followed by while (condition).');
            this.index += 1;
            const condition = formatTokens(this.readParenthesized()) || 'condition';
            if (this.peek() === ';') this.index += 1;
            return { kind: 'do', condition, body };
        }
        if (token === 'switch') {
            this.index += 1;
            const expression = formatTokens(this.readParenthesized()) || 'value';
            this.expect('{');
            const cases = [];
            while (this.index < this.tokens.length && this.peek() !== '}') {
                const labels = [];
                let fallthrough = true;
                while (this.peek() === 'case' || this.peek() === 'default') {
                    const isDefault = this.peek() === 'default';
                    this.index += 1;
                    const value = [];
                    let depth = 0;
                    while (this.index < this.tokens.length) {
                        const item = this.peek();
                        if ((item === ':' || item === '->') && depth === 0) break;
                        if (item === '(' || item === '[') depth += 1;
                        if (item === ')' || item === ']') depth -= 1;
                        value.push(item);
                        this.index += 1;
                    }
                    if (this.peek() === ':') this.expect(':');
                    else {
                        this.expect('->');
                        fallthrough = false;
                    }
                    if (isDefault) {
                        labels.push(null);
                    } else {
                        const alternatives = [];
                        let alternative = [];
                        let alternativeDepth = 0;
                        for (const item of value) {
                            if (item === ',' && alternativeDepth === 0) {
                                alternatives.push(alternative);
                                alternative = [];
                            } else {
                                if (item === '(' || item === '[') alternativeDepth += 1;
                                if (item === ')' || item === ']') alternativeDepth -= 1;
                                alternative.push(item);
                            }
                        }
                        alternatives.push(alternative);
                        labels.push(...alternatives.map(formatTokens));
                    }
                }
                if (!labels.length) throw new Error('Expected a case or default label inside switch.');
                const statements = [];
                while (this.index < this.tokens.length && this.peek() !== '}'
                    && this.peek() !== 'case' && this.peek() !== 'default') {
                    statements.push(this.parseStatement());
                }
                cases.push({ labels, fallthrough, body: { kind: 'block', statements } });
            }
            this.expect('}');
            return { kind: 'switch', expression, cases };
        }
        if (token === 'break' || token === 'continue') {
            this.index += 1;
            if (this.peek() === ';') this.index += 1;
            return { kind: token };
        }
        if (token === 'return' || token === 'throw') {
            const words = this.readSimpleStatement();
            return { kind: 'terminal', text: formatTokens(words) };
        }
        return this.readOrdinaryStatement();
    }

    readSimpleStatement() {
        const words = [];
        let depth = 0;
        while (this.index < this.tokens.length) {
            const token = this.peek();
            if (token === ';' && depth === 0) {
                words.push(token);
                this.index += 1;
                break;
            }
            if (token === '}' && depth === 0) break;
            if (token === '(' || token === '[') depth += 1;
            if (token === ')' || token === ']') depth -= 1;
            words.push(token);
            this.index += 1;
        }
        return words;
    }

    readOrdinaryStatement() {
        const words = [];
        let depth = 0;
        let braceDepth = 0;
        while (this.index < this.tokens.length) {
            const token = this.peek();
            if (token === ';' && depth === 0 && braceDepth === 0) {
                words.push(token);
                this.index += 1;
                break;
            }
            if (token === '}' && depth === 0) {
                if (braceDepth === 0) break;
                braceDepth -= 1;
                words.push(token);
                this.index += 1;
                continue;
            }
            if (token === '{' && depth === 0 && !words.includes('=')) {
                const body = this.parseBlock();
                if (this.peek() === ';') this.index += 1;
                return body;
            }
            if (token === '{' && depth === 0) braceDepth += 1;
            if (token === '(' || token === '[') depth += 1;
            if (token === ')' || token === ']') depth -= 1;
            words.push(token);
            this.index += 1;
        }
        const text = formatTokens(words);
        return text ? { kind: 'process', text } : { kind: 'block', statements: [] };
    }
}

function convertCodeToFlowchart(source) {
    if (typeof source !== 'string' || !source.trim()) {
        throw new Error('Paste a function or code block to convert.');
    }
    if (source.length > MAX_SOURCE_LENGTH) {
        throw new Error('The source exceeds 1,000,000 characters. Paste one function or a smaller section of code.');
    }
    const syntax = new CodeParser(tokenize(source)).parseAll();
    const nodes = [];
    let nextId = 1;
    const endNode = addNode('process', 'End');
    const startNode = addNode('process', 'Start');

    function addNode(type, text) {
        if (nodes.length >= MAX_NODE_COUNT) {
            throw new Error(`The conversion would exceed ${MAX_NODE_COUNT} chart steps. Convert a smaller function or section.`);
        }
        const node = type === 'decision'
            ? { id: nextId++, type, text, x: 900, y: 120, yes: null, no: null }
            : { id: nextId++, type, text, x: 900, y: 120, next: null };
        nodes.push(node);
        return node;
    }

    function connect(node, outlet, targetId) {
        node[outlet] = targetId;
    }

    function compileSequence(statements, continuation, context) {
        let next = continuation;
        let index = statements.length - 1;
        while (index >= 0) {
            const statement = statements[index];
            if (statement.kind === 'process') {
                const group = [statement.text];
                index -= 1;
                while (index >= 0 && statements[index].kind === 'process' && group.length < 8
                    && group.join('\n').length + statements[index].text.length < 700) {
                    group.unshift(statements[index].text);
                    index -= 1;
                }
                const node = addNode('process', group.join('\n'));
                connect(node, 'next', next);
                next = node.id;
            } else {
                next = compileStatement(statement, next, context);
                index -= 1;
            }
        }
        return next;
    }

    function compileStatement(statement, continuation, context) {
        if (statement.kind === 'block') return compileSequence(statement.statements, continuation, context);
        if (statement.kind === 'process') {
            const node = addNode('process', statement.text);
            connect(node, 'next', continuation);
            return node.id;
        }
        if (statement.kind === 'terminal') {
            const node = addNode('process', statement.text || 'return');
            connect(node, 'next', endNode.id);
            return node.id;
        }
        if (statement.kind === 'break') return context.breakTarget || endNode.id;
        if (statement.kind === 'continue') return context.continueTarget || endNode.id;
        if (statement.kind === 'if') {
            const decision = addNode('decision', statement.condition);
            connect(decision, 'yes', compileStatement(statement.yes, continuation, context));
            connect(decision, 'no', statement.no
                ? compileStatement(statement.no, continuation, context)
                : continuation);
            return decision.id;
        }
        if (statement.kind === 'while' || statement.kind === 'for' || statement.kind === 'do') {
            const decision = addNode('decision', statement.condition);
            const update = statement.kind === 'for' && statement.update
                ? addNode('process', statement.update)
                : null;
            if (update) connect(update, 'next', decision.id);
            const bodyContinuation = update ? update.id : decision.id;
            const bodyEntry = compileStatement(statement.body, bodyContinuation, {
                breakTarget: continuation,
                continueTarget: bodyContinuation
            });
            connect(decision, 'yes', bodyEntry);
            connect(decision, 'no', continuation);
            if (statement.kind === 'do') return bodyEntry;
            if (statement.kind === 'for' && statement.init) {
                const init = addNode('process', statement.init);
                connect(init, 'next', decision.id);
                return init.id;
            }
            return decision.id;
        }
        if (statement.kind === 'switch') {
            let fallthrough = continuation;
            const entries = new Array(statement.cases.length);
            for (let index = statement.cases.length - 1; index >= 0; index -= 1) {
                const nextCase = statement.cases[index].fallthrough ? fallthrough : continuation;
                entries[index] = compileStatement(statement.cases[index].body, nextCase, {
                    ...context,
                    breakTarget: continuation
                });
                fallthrough = entries[index];
            }
            const defaultIndex = statement.cases.findIndex(item => item.labels.includes(null));
            let fallback = defaultIndex === -1 ? continuation : entries[defaultIndex];
            for (let index = statement.cases.length - 1; index >= 0; index -= 1) {
                for (const label of statement.cases[index].labels) {
                    if (label === null) continue;
                    const decision = addNode('decision', `${statement.expression} == ${label}`);
                    connect(decision, 'yes', entries[index]);
                    connect(decision, 'no', fallback);
                    fallback = decision.id;
                }
            }
            return fallback;
        }
        return continuation;
    }

    const entryId = compileStatement(syntax, endNode.id, {});
    connect(startNode, 'next', entryId);
    if (nodes.length > MAX_NODE_COUNT) {
        throw new Error(`The conversion would exceed ${MAX_NODE_COUNT} chart steps. Convert a smaller function or section.`);
    }
    return { nodes, nextId };
}

if (typeof window !== 'undefined') {
    window.MFCGCodeConverter = { convertCodeToFlowchart };
}
if (typeof module === 'object' && module.exports) {
    module.exports = { convertCodeToFlowchart };
}
