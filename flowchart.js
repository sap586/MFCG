const repo = 'OWNER/REPOSITORY';
const branch = 'main';
const workflow = 'build-flowchart.yml';
const filenamePattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const maxFlowchartBytes = 50000;

const form = document.getElementById('flowchartForm');
const nodesList = document.getElementById('flowchartNodes');
const flowchartViewport = document.getElementById('flowchartViewport');
const flowchartScaleWrapper = document.getElementById('flowchartScaleWrapper');
const flowchartCanvas = document.getElementById('flowchartCanvas');
const connectionsSvg = document.getElementById('connectionsSvg');
const emptyFlowchart = document.getElementById('emptyFlowchart');
const zoomLevel = document.getElementById('zoomLevel');
const addNodeButton = document.getElementById('addNodeButton');
const nodeTypeMenu = document.getElementById('nodeTypeMenu');
const cancelConnectionButton = document.getElementById('cancelConnectionButton');
const finishButton = document.getElementById('finishButton');
const filenameField = document.getElementById('pdfName');
const tokenField = document.getElementById('githubToken');
const status = document.getElementById('status');
const compileButton = document.getElementById('compileButton');
const pdfDownloadLink = document.getElementById('pdfDownloadLink');

let flowchart = { nodes: [], nextId: 1 };
let loaded = false;
let locked = false;
let saving = false;
let pendingConnection = null;
let pendingPointer = null;
let pendingAddPosition = null;
let nodeElements = new Map();
let lastPdfObjectUrl = null;
let zoom = 1;
let canvasWidth = 1800;
let canvasHeight = 1200;
const canvasPadding = 1200;

function setStatus(message) {
    status.textContent = message;
}

async function githubRequest(url, token, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            Accept: 'application/vnd.github+json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...options.headers
        }
    });
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || `GitHub request failed (${response.status})`);
    }
    return response.status === 204 ? null : response.json();
}

function initializeFlowchart() {
    flowchart = { nodes: [], nextId: 1 };
    loaded = true;
    renderNodes();
    updateActions();
    setStatus('Add a process or decision step to begin.');
}

function defaultPosition(index) {
    const commonPositions = [
        { x: 480, y: 160 },
        { x: 480, y: 440 },
        { x: 160, y: 440 },
        { x: 800, y: 440 },
        { x: 480, y: 760 }
    ];
    if (index < commonPositions.length) return commonPositions[index];
    const extraIndex = index - commonPositions.length;
    return {
        x: 140 + (extraIndex % 4) * 420,
        y: 760 + Math.floor(extraIndex / 4) * 280
    };
}

function setZoom(nextZoom, clientX, clientY) {
    const viewportRect = flowchartViewport.getBoundingClientRect();
    const anchorX = clientX === undefined ? viewportRect.left + viewportRect.width / 2 : clientX;
    const anchorY = clientY === undefined ? viewportRect.top + viewportRect.height / 2 : clientY;
    const offsetX = anchorX - viewportRect.left;
    const offsetY = anchorY - viewportRect.top;
    const canvasX = (flowchartViewport.scrollLeft + offsetX) / zoom - canvasPadding;
    const canvasY = (flowchartViewport.scrollTop + offsetY) / zoom - canvasPadding;

    zoom = Math.max(0.35, Math.min(2.5, nextZoom));
    flowchartCanvas.style.transform = `scale(${zoom})`;
    updateZoomTypography();
    updateCanvasSize();
    flowchartViewport.scrollLeft = (canvasX + canvasPadding) * zoom - offsetX;
    flowchartViewport.scrollTop = (canvasY + canvasPadding) * zoom - offsetY;
    zoomLevel.value = `${Math.round(zoom * 100)}%`;
    zoomLevel.textContent = zoomLevel.value;
    renderConnections();
}

function updateZoomTypography() {
    const counterScale = 1 / zoom;
    for (const node of flowchart.nodes) {
        const element = nodeElements.get(node.id);
        if (!element) continue;

        const shape = element.querySelector('.flowchart-shape');
        const textarea = shape.querySelector('textarea');
        textarea.style.fontSize = `${16 * counterScale}px`;
        fitNodeText(textarea, shape, node.type);
        setNodePosition(element, node);

        const moveButton = element.querySelector('.node-drag-handle');
        moveButton.style.width = `${30 * counterScale}px`;
        moveButton.style.height = `${30 * counterScale}px`;
        const moveIcon = moveButton.querySelector('svg');
        moveIcon.style.width = `${18 * counterScale}px`;
        moveIcon.style.height = `${18 * counterScale}px`;

        const removeButton = element.querySelector('.remove-node-button');
        removeButton.style.width = `${30 * counterScale}px`;
        removeButton.style.height = `${30 * counterScale}px`;
        removeButton.style.fontSize = `${20 * counterScale}px`;

        element.querySelectorAll('.connector-label').forEach(label => {
            label.style.fontSize = `${14 * counterScale}px`;
        });
    }
    emptyFlowchart.style.fontSize = `${14 * counterScale}px`;
}

function updateCanvasSize() {
    let requiredWidth = 1800;
    let requiredHeight = 1200;
    for (const node of flowchart.nodes) {
        const element = nodeElements.get(node.id);
        const shape = element?.querySelector('.flowchart-shape');
        if (!element || !shape) continue;
        requiredWidth = Math.max(requiredWidth, node.x + element.offsetWidth / 2 + 120);
        requiredHeight = Math.max(requiredHeight, node.y + shape.offsetHeight / 2 + 120);
    }

    const nextWidth = Math.ceil(requiredWidth / 600) * 600;
    const nextHeight = Math.ceil(requiredHeight / 600) * 600;
    canvasWidth = Math.max(canvasWidth, nextWidth);
    canvasHeight = Math.max(canvasHeight, nextHeight);
    flowchartCanvas.style.width = `${canvasWidth}px`;
    flowchartCanvas.style.height = `${canvasHeight}px`;
    flowchartCanvas.style.marginLeft = `${canvasPadding * zoom}px`;
    flowchartCanvas.style.marginTop = `${canvasPadding * zoom}px`;
    flowchartScaleWrapper.style.width = `${(canvasWidth + canvasPadding * 2) * zoom}px`;
    flowchartScaleWrapper.style.height = `${(canvasHeight + canvasPadding * 2) * zoom}px`;
}

function addNode(type, position = pendingAddPosition) {
    const id = flowchart.nextId++;
    const nodePosition = position || defaultPosition(flowchart.nodes.length);
    flowchart.nodes.push(type === 'process'
        ? { id, type, text: '', x: nodePosition.x, y: nodePosition.y, next: null }
        : { id, type, text: '', x: nodePosition.x, y: nodePosition.y, yes: null, no: null });
    locked = false;
    closeNodeTypeMenu();
    renderNodes();
    updateActions();
    setStatus('Step added. Drag it into place, enter its text, and connect the handles.');
}

function markEdited() {
    locked = false;
    updateActions();
}

function setNodePosition(element, node) {
    const shape = element.querySelector('.flowchart-shape');
    element.style.left = `${node.x - element.offsetWidth / 2}px`;
    element.style.top = `${node.y - shape.offsetHeight / 2}px`;
}

function fitNodeText(textarea, shape, type) {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.max(textarea.scrollHeight, type === 'decision' ? 72 : 88)}px`;
    if (type === 'decision') {
        shape.style.height = `${Math.max(180, textarea.scrollHeight + 72)}px`;
    }
}

function createHandle(className, label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `connector-handle ${className}`;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.disabled = locked;
    button.addEventListener('click', event => {
        event.stopPropagation();
        if (!locked) onClick(button);
    });
    return button;
}

function startConnection(node, outlet, button) {
    if (pendingConnection?.sourceId === node.id && pendingConnection.outlet === outlet) {
        cancelPendingConnection();
        return;
    }
    pendingConnection = { sourceId: node.id, outlet };
    nodesList.querySelectorAll('.connector-handle').forEach(handle => {
        handle.classList.toggle('is-selected', handle === button);
        handle.classList.toggle('connection-target', handle.classList.contains('input-handle'));
    });
    cancelConnectionButton.hidden = false;
    setStatus(`Choose a destination step for the ${outlet === 'next' ? 'process' : outlet} output.`);
    renderConnections();
}

function connectToNode(targetNode) {
    if (!pendingConnection) {
        setStatus('Select an output handle first, then choose a destination input.');
        return;
    }
    if (pendingConnection.sourceId === targetNode.id) {
        setStatus('Connect an output to a different step.');
        return;
    }
    const sourceNode = flowchart.nodes.find(node => node.id === pendingConnection.sourceId);
    sourceNode[pendingConnection.outlet] = targetNode.id;
    pendingConnection = null;
    pendingPointer = null;
    cancelConnectionButton.hidden = true;
    markEdited();
    renderNodes();
    setStatus('Connection added. Finish the flow chart when you are ready.');
}

function enableNodeDragging(element, node, dragHandle) {
    dragHandle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || locked) return;
        event.preventDefault();
        const startX = event.clientX;
        const startY = event.clientY;
        const originX = node.x;
        const originY = node.y;
        markEdited();

        const move = moveEvent => {
            if (moveEvent.pointerId !== event.pointerId) return;
            node.x = Math.max(0, originX + (moveEvent.clientX - startX) / zoom);
            node.y = Math.max(0, originY + (moveEvent.clientY - startY) / zoom);
            setNodePosition(element, node);
            updateCanvasSize();
            renderConnections();
        };
        const stop = stopEvent => {
            if (stopEvent.pointerId !== event.pointerId) return;
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', stop);
            document.removeEventListener('pointercancel', stop);
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', stop);
        document.addEventListener('pointercancel', stop);
    });
}

function renderNodes() {
    nodesList.replaceChildren();
    nodeElements = new Map();
    emptyFlowchart.hidden = flowchart.nodes.length > 0;

    flowchart.nodes.forEach((node, index) => {
        const element = document.createElement('article');
        element.className = 'flowchart-node';
        element.dataset.nodeId = String(node.id);
        element.setAttribute('aria-label', `${node.type === 'process' ? 'Process' : 'Decision'} step ${index + 1}`);

        const tools = document.createElement('div');
        tools.className = 'flowchart-node-tools';
        const dragHandle = document.createElement('button');
        dragHandle.type = 'button';
        dragHandle.className = 'node-drag-handle';
        dragHandle.title = `Move step ${index + 1}`;
        dragHandle.setAttribute('aria-label', `Move step ${index + 1}`);
        dragHandle.disabled = locked;
        const moveIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        moveIcon.setAttribute('viewBox', '0 0 24 24');
        moveIcon.setAttribute('aria-hidden', 'true');
        moveIcon.classList.add('move-icon');
        moveIcon.append(makeSvgElement('path', {
            d: 'M12 3v18 M3 12h18 M12 3l-3 3 M12 3l3 3 M12 21l-3-3 M12 21l3-3 M3 12l3-3 M3 12l3 3 M21 12l-3-3 M21 12l-3 3'
        }));
        dragHandle.append(moveIcon);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-node-button';
        remove.textContent = '×';
        remove.title = `Remove step ${index + 1}`;
        remove.setAttribute('aria-label', `Remove step ${index + 1}`);
        remove.disabled = locked;
        remove.addEventListener('click', () => {
            flowchart.nodes.splice(index, 1);
            flowchart.nodes.forEach(other => {
                for (const outlet of other.type === 'process' ? ['next'] : ['yes', 'no']) {
                    if (other[outlet] === node.id) other[outlet] = null;
                }
            });
            cancelPendingConnection();
            markEdited();
            renderNodes();
            setStatus('Step removed. Any connections to it were cleared.');
        });
        tools.append(dragHandle, remove);

        const shape = document.createElement('div');
        shape.className = `flowchart-shape ${node.type}`;
        const textarea = document.createElement('textarea');
        textarea.value = node.text;
        textarea.rows = 2;
        textarea.placeholder = 'Enter step text...';
        textarea.setAttribute('aria-label', `Text for step ${index + 1}`);
        textarea.disabled = locked;
        textarea.addEventListener('input', () => {
            node.text = textarea.value;
            fitNodeText(textarea, shape, node.type);
            setNodePosition(element, node);
            updateCanvasSize();
            markEdited();
            renderConnections();
        });
        shape.append(textarea);
        element.append(tools, shape);

        element.append(createHandle('input-handle', `Input for step ${index + 1}`, () => connectToNode(node)));
        if (node.type === 'process') {
            element.append(createHandle('process-output', `Connect output from step ${index + 1}`, button =>
                startConnection(node, 'next', button)));
        } else {
            const yesLabel = document.createElement('span');
            yesLabel.className = 'connector-label yes-label';
            yesLabel.textContent = 'Yes';
            const noLabel = document.createElement('span');
            noLabel.className = 'connector-label no-label';
            noLabel.textContent = 'No';
            element.append(
                yesLabel,
                noLabel,
                createHandle('decision-output-yes', `Connect Yes output from step ${index + 1}`, button =>
                    startConnection(node, 'yes', button)),
                createHandle('decision-output-no', `Connect No output from step ${index + 1}`, button =>
                    startConnection(node, 'no', button))
            );
        }

        nodesList.append(element);
        nodeElements.set(node.id, element);
        fitNodeText(textarea, shape, node.type);
        setNodePosition(element, node);
        enableNodeDragging(element, node, dragHandle);
    });

    updateZoomTypography();
    updateCanvasSize();
    addNodeButton.disabled = !loaded || locked;
    nodesList.classList.toggle('is-locked', locked);
    if (locked) cancelPendingConnection();
    renderConnections();
}

function connectorPoint(nodeId, selector) {
    const handle = nodeElements.get(nodeId)?.querySelector(selector);
    if (!handle) return null;
    const handleRect = handle.getBoundingClientRect();
    const canvasRect = flowchartCanvas.getBoundingClientRect();
    return {
        x: (handleRect.left + handleRect.width / 2 - canvasRect.left) / zoom,
        y: (handleRect.top + handleRect.height / 2 - canvasRect.top) / zoom
    };
}

function makeSvgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
}

function renderConnections() {
    connectionsSvg.querySelectorAll('.edge-line, .edge-label, .pending-line').forEach(edge => edge.remove());

    for (const node of flowchart.nodes) {
        const outputs = node.type === 'process'
            ? [{ outlet: 'next', targetId: node.next }]
            : [{ outlet: 'yes', targetId: node.yes }, { outlet: 'no', targetId: node.no }];
        for (const { outlet, targetId } of outputs) {
            if (targetId === null || !nodeElements.has(targetId)) continue;
            const outputSelector = node.type === 'process'
                ? '.process-output'
                : `.decision-output-${outlet}`;
            const start = connectorPoint(node.id, outputSelector);
            const end = connectorPoint(targetId, '.input-handle');
            if (!start || !end) continue;

            const bend = Math.max(55, Math.min(150, Math.abs(end.y - start.y) * 0.4));
            let controlOne = { x: start.x, y: start.y + bend };
            if (node.type === 'decision') {
                controlOne = {
                    x: start.x + (outlet === 'yes' ? -70 : 70),
                    y: start.y
                };
            }
            const controlTwo = { x: end.x, y: end.y - bend };
            const path = makeSvgElement('path', {
                class: 'edge-line',
                d: `M ${start.x} ${start.y} C ${controlOne.x} ${controlOne.y}, ${controlTwo.x} ${controlTwo.y}, ${end.x} ${end.y}`,
                'marker-end': 'url(#flowArrow)'
            });
            connectionsSvg.append(path);
        }
    }

    if (pendingConnection) {
        const source = flowchart.nodes.find(node => node.id === pendingConnection.sourceId);
        const selector = source.type === 'process'
            ? '.process-output'
            : `.decision-output-${pendingConnection.outlet}`;
        const start = connectorPoint(source.id, selector);
        if (start && pendingPointer) {
            connectionsSvg.append(makeSvgElement('path', {
                class: 'pending-line',
                d: `M ${start.x} ${start.y} L ${pendingPointer.x} ${pendingPointer.y}`
            }));
        }
    }
}

function cancelPendingConnection() {
    pendingConnection = null;
    pendingPointer = null;
    cancelConnectionButton.hidden = true;
    nodesList.querySelectorAll('.connector-handle').forEach(handle => {
        handle.classList.remove('is-selected', 'connection-target');
    });
    renderConnections();
}

function validateFlowchart() {
    if (!flowchart.nodes.length) return 'Add at least one step before finishing.';
    for (let index = 0; index < flowchart.nodes.length; index += 1) {
        const node = flowchart.nodes[index];
        if (!node.text.trim()) return `Enter text for step ${index + 1}.`;
        if (node.type === 'decision' && (node.yes === null || node.no === null)) {
            return `Connect both Yes and No outputs for decision step ${index + 1}.`;
        }
    }
    return '';
}

function arrangeFlowchart() {
    const nodes = flowchart.nodes;
    const nodesById = new Map(nodes.map(node => [node.id, node]));
    const incoming = new Map(nodes.map(node => [node.id, []]));
    const outgoing = node => (node.type === 'process'
        ? [['next', node.next]]
        : [['yes', node.yes], ['no', node.no]])
        .filter(([, targetId]) => nodesById.has(targetId));

    for (const node of nodes) {
        for (const [outlet, targetId] of outgoing(node)) {
            incoming.get(targetId).push({ node, outlet });
        }
    }

    const ranks = new Map(nodes.map(node => [node.id, 0]));
    const inDegree = new Map(nodes.map(node => [node.id, incoming.get(node.id).length]));
    const ready = nodes.filter(node => inDegree.get(node.id) === 0);
    const orderedNodes = [];

    for (let readyIndex = 0; readyIndex < ready.length; readyIndex += 1) {
        const node = ready[readyIndex];
        orderedNodes.push(node);
        for (const [, targetId] of outgoing(node)) {
            ranks.set(targetId, Math.max(ranks.get(targetId), ranks.get(node.id) + 1));
            inDegree.set(targetId, inDegree.get(targetId) - 1);
            if (inDegree.get(targetId) === 0) ready.push(nodesById.get(targetId));
        }
    }

    if (orderedNodes.length !== nodes.length) {
        const visited = new Set();
        const queue = [];
        orderedNodes.length = 0;
        let queueIndex = 0;
        const addRoot = (node, rank) => {
            if (visited.has(node.id)) return;
            visited.add(node.id);
            ranks.set(node.id, rank);
            queue.push(node);
        };

        for (const node of nodes) {
            if (incoming.get(node.id).length === 0) addRoot(node, 0);
        }
        while (orderedNodes.length < nodes.length) {
            while (queueIndex < queue.length) {
                const node = queue[queueIndex];
                queueIndex += 1;
                orderedNodes.push(node);
                for (const [, targetId] of outgoing(node)) {
                    if (!visited.has(targetId)) addRoot(nodesById.get(targetId), ranks.get(node.id) + 1);
                }
            }
            if (orderedNodes.length < nodes.length) {
                addRoot(nodes.find(node => !visited.has(node.id)), 0);
            }
        }
    }

    const layers = [];
    for (const node of orderedNodes) {
        const rank = ranks.get(node.id);
        if (!layers[rank]) layers[rank] = [];
        layers[rank].push(node);
    }

    const originalOrder = new Map(nodes.map((node, index) => [node.id, index]));
    const horizontalPositions = new Map();
    const branchBias = { yes: -0.35, no: 0.35, next: 0 };
    layers.forEach((layer, rank) => {
        const score = node => {
            const parents = incoming.get(node.id)
                .filter(parent => ranks.get(parent.node.id) < rank);
            if (!parents.length) return originalOrder.get(node.id);
            return parents.reduce((total, parent) =>
                total + horizontalPositions.get(parent.node.id) + branchBias[parent.outlet], 0) / parents.length;
        };
        layer.sort((first, second) =>
            score(first) - score(second) || originalOrder.get(first.id) - originalOrder.get(second.id));
        layer.forEach((node, index) =>
            horizontalPositions.set(node.id, index - (layer.length - 1) / 2));
    });

    const horizontalGap = 180;
    const widestLayer = layers.reduce((widest, layer) => Math.max(widest, layer.length), 0);
    const centerX = Math.max(900, ((widestLayer - 1) * (270 + horizontalGap)) / 2 + 135);
    let nextY = 120;
    for (const layer of layers) {
        const rowHeight = layer.reduce((height, node) => {
            const shape = nodeElements.get(node.id)?.querySelector('.flowchart-shape');
            return Math.max(height, shape?.offsetHeight || (node.type === 'decision' ? 180 : 112));
        }, 0);
        const centerY = nextY + rowHeight / 2;
        layer.forEach((node, index) => {
            node.x = centerX + (index - (layer.length - 1) / 2) * (270 + horizontalGap);
            node.y = centerY;
        });
        nextY += rowHeight + 160;
    }
}

function updateActions() {
    finishButton.disabled = !loaded;
    finishButton.textContent = locked ? 'Edit flow chart' : 'Finish / Done';
    compileButton.disabled = !loaded || !locked || saving;
}

function closeNodeTypeMenu() {
    nodeTypeMenu.hidden = true;
    nodeTypeMenu.classList.remove('is-context-menu');
    nodeTypeMenu.style.removeProperty('left');
    nodeTypeMenu.style.removeProperty('top');
    addNodeButton.setAttribute('aria-expanded', 'false');
    pendingAddPosition = null;
}

function openNodeTypeMenuAt(clientX, clientY) {
    nodeTypeMenu.classList.add('is-context-menu');
    nodeTypeMenu.hidden = false;
    addNodeButton.setAttribute('aria-expanded', 'true');
    const menuRect = nodeTypeMenu.getBoundingClientRect();
    const left = Math.max(8, Math.min(clientX, innerWidth - menuRect.width - 8));
    const top = Math.max(8, Math.min(clientY, innerHeight - menuRect.height - 8));
    nodeTypeMenu.style.left = `${left}px`;
    nodeTypeMenu.style.top = `${top}px`;
}

async function waitForWorkflow(requestId, token) {
    const runName = `MFCG-${requestId}`;
    const runsUrl = `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?branch=${encodeURIComponent(branch)}&event=workflow_dispatch&per_page=20`;
    const deadline = Date.now() + 10 * 60 * 1000;

    while (Date.now() < deadline) {
        const result = await githubRequest(runsUrl, token);
        const run = result.workflow_runs.find(candidate => candidate.display_title === runName);
        if (run?.status === 'completed') {
            if (run.conclusion !== 'success') {
                throw new Error(`The PDF build finished with status: ${run.conclusion || 'unknown'}.`);
            }
            return;
        }
        setStatus(run ? 'Compiling TeX and publishing the PDF...' : 'Waiting for the build to start...');
        await new Promise(resolve => setTimeout(resolve, 5000));
    }

    throw new Error('The PDF build did not finish within 10 minutes.');
}

async function downloadGeneratedPdf(filename, requestId) {
    const pdfUrl = new URL(
        `pdfs/${encodeURIComponent(filename)}-${requestId}.pdf`,
        document.baseURI
    );
    const response = await fetch(pdfUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`The published PDF could not be downloaded (${response.status}).`);

    const blob = await response.blob();
    if (lastPdfObjectUrl) URL.revokeObjectURL(lastPdfObjectUrl);
    lastPdfObjectUrl = URL.createObjectURL(blob);
    pdfDownloadLink.href = lastPdfObjectUrl;
    pdfDownloadLink.download = `${filename}.pdf`;
    pdfDownloadLink.hidden = false;
    pdfDownloadLink.click();
}

addNodeButton.addEventListener('click', () => {
    if (!nodeTypeMenu.hidden) {
        closeNodeTypeMenu();
        return;
    }
    pendingAddPosition = null;
    nodeTypeMenu.classList.remove('is-context-menu');
    nodeTypeMenu.style.removeProperty('left');
    nodeTypeMenu.style.removeProperty('top');
    nodeTypeMenu.hidden = false;
    addNodeButton.setAttribute('aria-expanded', 'true');
});

cancelConnectionButton.addEventListener('click', cancelPendingConnection);

flowchartViewport.addEventListener('pointermove', event => {
    if (!pendingConnection) return;
    const canvasRect = flowchartCanvas.getBoundingClientRect();
    pendingPointer = {
        x: (event.clientX - canvasRect.left) / zoom,
        y: (event.clientY - canvasRect.top) / zoom
    };
    renderConnections();
});

flowchartViewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.flowchart-node')) return;
    if (![flowchartCanvas, nodesList, connectionsSvg].includes(event.target)) return;

    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const scrollLeft = flowchartViewport.scrollLeft;
    const scrollTop = flowchartViewport.scrollTop;
    flowchartViewport.classList.add('is-panning');

    const move = moveEvent => {
        if (moveEvent.pointerId !== event.pointerId) return;
        flowchartViewport.scrollLeft = scrollLeft - (moveEvent.clientX - startX);
        flowchartViewport.scrollTop = scrollTop - (moveEvent.clientY - startY);
    };
    const stop = stopEvent => {
        if (stopEvent.pointerId !== event.pointerId) return;
        flowchartViewport.classList.remove('is-panning');
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', stop);
        document.removeEventListener('pointercancel', stop);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
});

flowchartViewport.addEventListener('contextmenu', event => {
    if (!loaded || locked || event.target.closest('.flowchart-node')) return;
    if (![flowchartCanvas, nodesList, connectionsSvg].includes(event.target)) return;

    event.preventDefault();
    const canvasRect = flowchartCanvas.getBoundingClientRect();
    pendingAddPosition = {
        x: Math.max(0, (event.clientX - canvasRect.left) / zoom),
        y: Math.max(0, (event.clientY - canvasRect.top) / zoom)
    };
    openNodeTypeMenuAt(event.clientX, event.clientY);
});

flowchartViewport.addEventListener('wheel', event => {
    if (!event.deltaY) return;
    event.preventDefault();
    setZoom(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1), event.clientX, event.clientY);
}, { passive: false });

flowchartViewport.addEventListener('scroll', renderConnections);
window.addEventListener('resize', renderConnections);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && pendingConnection) cancelPendingConnection();
});

nodeTypeMenu.querySelectorAll('[data-node-type]').forEach(button => {
    button.addEventListener('click', () => addNode(button.dataset.nodeType));
});

finishButton.addEventListener('click', () => {
    if (locked) {
        locked = false;
        renderNodes();
        updateActions();
        setStatus('Editing is enabled. Finish the flow chart again before compiling.');
        return;
    }
    const validationMessage = validateFlowchart();
    if (validationMessage) {
        setStatus(validationMessage);
        return;
    }
    arrangeFlowchart();
    locked = true;
    renderNodes();
    updateActions();
    setStatus('Flow chart arranged and locked. Your step text is unchanged. Compile the PDF when you are ready.');
});

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!locked) {
        setStatus('Finish the flow chart before compiling it.');
        return;
    }
    const token = tokenField.value.trim();
    const filename = filenameField.value.trim().replace(/\.pdf$/i, '');
    if (!token) {
        setStatus('Enter a GitHub token with Actions read and write access.');
        tokenField.focus();
        return;
    }
    if (!filenamePattern.test(filename)) {
        setStatus('Enter a PDF name using only letters, numbers, hyphens or underscores (up to 80 characters).');
        return;
    }

    const flowchartJson = JSON.stringify(flowchart);
    if (new TextEncoder().encode(flowchartJson).length > maxFlowchartBytes) {
        setStatus('This flow chart is too large to send to GitHub Actions. Reduce the text or number of steps.');
        return;
    }

    const requestId = crypto.randomUUID().replace(/-/g, '');
    saving = true;
    updateActions();
    try {
        pdfDownloadLink.hidden = true;
        setStatus('Starting the TeX build...');
        await githubRequest(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, token, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ref: branch,
                inputs: {
                    pdf_name: filename,
                    request_id: requestId,
                    flowchart_json: flowchartJson
                }
            })
        });
        await waitForWorkflow(requestId, token);
        setStatus('Build complete. Downloading your PDF...');
        await downloadGeneratedPdf(filename, requestId);
        setStatus('PDF downloaded. If your browser blocked the automatic download, use the link below.');
    } catch (error) {
        setStatus(`Could not complete the PDF build: ${error.message}`);
    } finally {
        saving = false;
        updateActions();
    }
});

updateCanvasSize();
flowchartViewport.scrollLeft = canvasPadding * zoom;
flowchartViewport.scrollTop = canvasPadding * zoom;
initializeFlowchart();
