const PDF_POINTS_PER_CSS_PIXEL = 0.75;
const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_CANVAS_DIMENSION = 12_000;
const PDF_TILE_WIDTH = 1123;
const PDF_TILE_HEIGHT = 1587;
const PDF_TILE_OVERLAP = 300;
const MAX_PDF_PAGES = 500;

function bytes(text) {
    return new TextEncoder().encode(text);
}

function concatenate(chunks) {
    const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const output = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
    }
    return output;
}

function buildPdfBytes(jpegBytes, imageWidth, imageHeight, pageWidth, pageHeight) {
    if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length === 0) {
        throw new Error('The rendered flow chart image is empty.');
    }
    if (![imageWidth, imageHeight, pageWidth, pageHeight].every(Number.isFinite)
        || imageWidth < 1 || imageHeight < 1 || pageWidth <= 0 || pageHeight <= 0) {
        throw new Error('The PDF page dimensions are invalid.');
    }

    const content = bytes(`q\n${pageWidth.toFixed(2)} 0 0 ${pageHeight.toFixed(2)} 0 0 cm\n/Im0 Do\nQ`);
    const objects = [
        bytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
        bytes('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
        bytes(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n`),
        concatenate([
            bytes(`4 0 obj\n<< /Length ${content.length} >>\nstream\n`),
            content,
            bytes('\nendstream\nendobj\n')
        ]),
        concatenate([
            bytes(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`),
            jpegBytes,
            bytes('\nendstream\nendobj\n')
        ])
    ];

    const chunks = [new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10])];
    const offsets = [0];
    let offset = chunks[0].length;
    for (const object of objects) {
        offsets.push(offset);
        chunks.push(object);
        offset += object.length;
    }

    const xrefOffset = offset;
    const xref = [
        `xref\n0 ${offsets.length}\n`,
        '0000000000 65535 f \n',
        ...offsets.slice(1).map(objectOffset => `${String(objectOffset).padStart(10, '0')} 00000 n \n`)
    ].join('');
    chunks.push(bytes(`${xref}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`));
    return concatenate(chunks);
}

function buildPdfBytesForPages(pages) {
    if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_PDF_PAGES) {
        throw new Error(`The PDF must contain between 1 and ${MAX_PDF_PAGES} pages.`);
    }
    for (const page of pages) {
        if (!(page.jpegBytes instanceof Uint8Array) || page.jpegBytes.length === 0
            || ![page.imageWidth, page.imageHeight, page.pageWidth, page.pageHeight].every(Number.isFinite)
            || page.imageWidth < 1 || page.imageHeight < 1 || page.pageWidth <= 0 || page.pageHeight <= 0) {
            throw new Error('A rendered PDF page has invalid image data or dimensions.');
        }
    }

    const pageObjectIds = pages.map((page, index) => 3 + index * 3);
    const kids = pageObjectIds.map(id => `${id} 0 R`).join(' ');
    const objects = [
        bytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
        bytes(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`)
    ];
    pages.forEach((page, index) => {
        const pageObjectId = pageObjectIds[index];
        const contentObjectId = pageObjectId + 1;
        const imageObjectId = pageObjectId + 2;
        const content = bytes(`q\n${page.pageWidth.toFixed(2)} 0 0 ${page.pageHeight.toFixed(2)} 0 0 cm\n/Im0 Do\nQ`);
        objects.push(
            bytes(`${pageObjectId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.pageWidth.toFixed(2)} ${page.pageHeight.toFixed(2)}] /Resources << /XObject << /Im0 ${imageObjectId} 0 R >> >> /Contents ${contentObjectId} 0 R >>\nendobj\n`),
            concatenate([
                bytes(`${contentObjectId} 0 obj\n<< /Length ${content.length} >>\nstream\n`),
                content,
                bytes('\nendstream\nendobj\n')
            ]),
            concatenate([
                bytes(`${imageObjectId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.imageWidth} /Height ${page.imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`),
                page.jpegBytes,
                bytes('\nendstream\nendobj\n')
            ])
        );
    });

    const chunks = [new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10])];
    const offsets = [0];
    let offset = chunks[0].length;
    for (const object of objects) {
        offsets.push(offset);
        chunks.push(object);
        offset += object.length;
    }
    const xrefOffset = offset;
    const xref = [
        `xref\n0 ${offsets.length}\n`,
        '0000000000 65535 f \n',
        ...offsets.slice(1).map(objectOffset => `${String(objectOffset).padStart(10, '0')} 00000 n \n`)
    ].join('');
    chunks.push(bytes(`${xref}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`));
    return concatenate(chunks);
}

function wrapText(context, text, maxWidth) {
    const lines = [];
    for (const paragraph of text.split(/\r?\n/)) {
        const bullet = /^\s*(?:[-*]\s+|\u2022\s*)/.test(paragraph);
        const content = paragraph.replace(/^\s*(?:[-*]\s+|\u2022\s*)/, '').trim();
        let line = bullet ? '\u2022 ' : '';
        for (const word of content.split(/\s+/).filter(Boolean)) {
            const candidate = line.trimEnd() ? `${line}${line.endsWith(' ') ? '' : ' '}${word}` : word;
            if (context.measureText(candidate).width <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line.trim()) lines.push(line);
            line = '';
            let piece = '';
            for (const character of word) {
                if (piece && context.measureText(piece + character).width > maxWidth) {
                    lines.push(piece);
                    piece = '';
                }
                piece += character;
            }
            line = piece;
        }
        lines.push(line);
    }
    return lines.length ? lines : [''];
}

function drawNodeText(context, node, bounds) {
    const padding = node.type === 'decision' ? 48 : 24;
    const maxWidth = bounds.width - padding * 2;
    const maxHeight = bounds.height - (node.type === 'decision' ? 48 : 20);
    let fontSize = 16;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#252a2a';
    context.font = `${fontSize}px Georgia, serif`;
    let lines = wrapText(context, node.text, maxWidth);
    if (lines.length * fontSize * 1.35 > maxHeight) {
        fontSize = Math.max(9, maxHeight / (lines.length * 1.35));
        context.font = `${fontSize}px Georgia, serif`;
        lines = wrapText(context, node.text, maxWidth);
    }
    const lineHeight = fontSize * 1.35;
    const firstLineY = node.y - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, index) => context.fillText(line, node.x, firstLineY + index * lineHeight));
}

function drawArrow(context, end, control) {
    const angle = Math.atan2(end.y - control.y, end.x - control.x);
    const size = 12;
    const wing = 5;
    const base = {
        x: end.x - Math.cos(angle) * size,
        y: end.y - Math.sin(angle) * size
    };
    const perpendicular = { x: -Math.sin(angle) * wing, y: Math.cos(angle) * wing };
    context.beginPath();
    context.moveTo(end.x, end.y);
    context.lineTo(base.x + perpendicular.x, base.y + perpendicular.y);
    context.lineTo(base.x - perpendicular.x, base.y - perpendicular.y);
    context.closePath();
    context.fill();
}

function drawConnections(context, flowchart, dimensions) {
    context.strokeStyle = '#252a2a';
    context.fillStyle = '#252a2a';
    context.lineWidth = 2.5;
    for (const node of flowchart.nodes) {
        const outputs = node.type === 'process'
            ? [{ outlet: 'next', targetId: node.next }]
            : [{ outlet: 'yes', targetId: node.yes }, { outlet: 'no', targetId: node.no }];
        for (const { outlet, targetId } of outputs) {
            const target = dimensions.get(targetId);
            if (targetId === null || !target) continue;

            const source = dimensions.get(node.id);
            const start = node.type === 'process'
                ? { x: node.x, y: node.y + source.height / 2 }
                : {
                    x: node.x + (outlet === 'yes' ? -source.elementWidth / 2 : source.elementWidth / 2),
                    y: node.y
                };
            const end = { x: target.node.x, y: target.node.y - target.height / 2 };
            const bend = Math.max(55, Math.min(150, Math.abs(end.y - start.y) * 0.4));
            const controlOne = node.type === 'decision'
                ? { x: start.x + (outlet === 'yes' ? -70 : 70), y: start.y }
                : { x: start.x, y: start.y + bend };
            const controlTwo = { x: end.x, y: end.y - bend };

            context.beginPath();
            context.moveTo(start.x, start.y);
            context.bezierCurveTo(controlOne.x, controlOne.y, controlTwo.x, controlTwo.y, end.x, end.y);
            context.stroke();
            drawArrow(context, end, controlTwo);

            if (node.type === 'decision') {
                const centerX = (
                    start.x + 3 * controlOne.x + 3 * controlTwo.x + end.x
                ) / 8;
                const centerY = (
                    start.y + 3 * controlOne.y + 3 * controlTwo.y + end.y
                ) / 8;
                const label = outlet === 'yes' ? 'Yes' : 'No';
                context.font = '14px Georgia, serif';
                const labelWidth = context.measureText(label).width;
                context.fillStyle = '#fff';
                context.fillRect(centerX - labelWidth / 2 - 4, centerY - 10, labelWidth + 8, 20);
                context.fillStyle = '#252a2a';
                context.textAlign = 'center';
                context.textBaseline = 'middle';
                context.fillText(label, centerX, centerY);
            }
        }
    }
}

function drawNodes(context, flowchart, dimensions) {
    context.lineWidth = 2;
    for (const node of flowchart.nodes) {
        const { width, height } = dimensions.get(node.id);
        context.beginPath();
        if (node.type === 'decision') {
            context.moveTo(node.x, node.y - height / 2);
            context.lineTo(node.x + width / 2, node.y);
            context.lineTo(node.x, node.y + height / 2);
            context.lineTo(node.x - width / 2, node.y);
            context.closePath();
            context.fillStyle = '#fff0dd';
            context.strokeStyle = '#d97816';
        } else {
            const left = node.x - width / 2;
            const top = node.y - height / 2;
            const radius = 12;
            context.moveTo(left + radius, top);
            context.lineTo(left + width - radius, top);
            context.quadraticCurveTo(left + width, top, left + width, top + radius);
            context.lineTo(left + width, top + height - radius);
            context.quadraticCurveTo(left + width, top + height, left + width - radius, top + height);
            context.lineTo(left + radius, top + height);
            context.quadraticCurveTo(left, top + height, left, top + height - radius);
            context.lineTo(left, top + radius);
            context.quadraticCurveTo(left, top, left + radius, top);
            context.closePath();
            context.fillStyle = '#e6e5fc';
            context.strokeStyle = '#786df0';
        }
        context.fill();
        context.stroke();
        drawNodeText(context, node, { width, height });
    }
}

function canvasToJpeg(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) resolve(blob);
            else reject(new Error('The browser could not render the PDF image.'));
        }, 'image/jpeg', 0.94);
    });
}

async function createFlowchartPdf(flowchart, nodeElements) {
    if (!flowchart.nodes.length) throw new Error('Add at least one step before downloading a PDF.');

    const dimensions = new Map();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of flowchart.nodes) {
        const element = nodeElements.get(node.id);
        const shape = element?.querySelector('.flowchart-shape');
        if (!element || !shape || !Number.isFinite(node.x) || !Number.isFinite(node.y)) {
            throw new Error('The flow chart contains a step that cannot be rendered.');
        }
        const width = shape.offsetWidth;
        const height = shape.offsetHeight;
        const elementWidth = element.offsetWidth;
        dimensions.set(node.id, { node, width, height, elementWidth });
        minX = Math.min(minX, node.x - elementWidth / 2);
        maxX = Math.max(maxX, node.x + elementWidth / 2);
        minY = Math.min(minY, node.y - height / 2);
        maxY = Math.max(maxY, node.y + height / 2);
    }

    const margin = 80;
    const logicalWidth = maxX - minX + margin * 2;
    const logicalHeight = maxY - minY + margin * 2;
    const pageWidth = logicalWidth * PDF_POINTS_PER_CSS_PIXEL;
    const pageHeight = logicalHeight * PDF_POINTS_PER_CSS_PIXEL;
    const scale = Math.min(
        2,
        Math.sqrt(MAX_CANVAS_PIXELS / (logicalWidth * logicalHeight)),
        MAX_CANVAS_DIMENSION / logicalWidth,
        MAX_CANVAS_DIMENSION / logicalHeight
    );
    if (pageWidth > 14_400 || pageHeight > 14_400 || !Number.isFinite(scale) || scale < 1) {
        const columnCount = Math.max(1, Math.ceil((logicalWidth - PDF_TILE_OVERLAP) / (PDF_TILE_WIDTH - PDF_TILE_OVERLAP)));
        const rowCount = Math.max(1, Math.ceil((logicalHeight - PDF_TILE_OVERLAP) / (PDF_TILE_HEIGHT - PDF_TILE_OVERLAP)));
        const pageCount = columnCount * rowCount;
        if (pageCount > MAX_PDF_PAGES) {
            throw new Error(`This chart would require ${pageCount} PDF pages. Split it into smaller charts (maximum ${MAX_PDF_PAGES} pages).`);
        }

        const tileScale = 1.5;
        const tileWidth = Math.min(PDF_TILE_WIDTH, logicalWidth);
        const tileHeight = Math.min(PDF_TILE_HEIGHT, logicalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(tileWidth * tileScale);
        canvas.height = Math.ceil(tileHeight * tileScale);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser does not support PDF generation.');

        const pages = [];
        for (let row = 0; row < rowCount; row += 1) {
            for (let column = 0; column < columnCount; column += 1) {
                const left = column * (PDF_TILE_WIDTH - PDF_TILE_OVERLAP);
                const top = row * (PDF_TILE_HEIGHT - PDF_TILE_OVERLAP);
                context.setTransform(1, 0, 0, 1, 0, 0);
                context.fillStyle = '#fff';
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.scale(tileScale, tileScale);
                context.translate(margin - minX - left, margin - minY - top);
                drawConnections(context, flowchart, dimensions);
                drawNodes(context, flowchart, dimensions);
                const jpeg = new Uint8Array(await (await canvasToJpeg(canvas)).arrayBuffer());
                pages.push({
                    jpegBytes: jpeg,
                    imageWidth: canvas.width,
                    imageHeight: canvas.height,
                    pageWidth: tileWidth * PDF_POINTS_PER_CSS_PIXEL,
                    pageHeight: tileHeight * PDF_POINTS_PER_CSS_PIXEL
                });
            }
        }
        const pdf = buildPdfBytesForPages(pages);
        return new Blob([pdf], { type: 'application/pdf' });
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(logicalWidth * scale);
    canvas.height = Math.ceil(logicalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser does not support PDF generation.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.translate(margin - minX, margin - minY);
    drawConnections(context, flowchart, dimensions);
    drawNodes(context, flowchart, dimensions);

    const jpeg = new Uint8Array(await (await canvasToJpeg(canvas)).arrayBuffer());
    const pdf = buildPdfBytes(jpeg, canvas.width, canvas.height, pageWidth, pageHeight);
    return new Blob([pdf], { type: 'application/pdf' });
}

if (typeof window !== 'undefined') {
    window.MFCGPdfGenerator = { createFlowchartPdf };
}
if (typeof module === 'object' && module.exports) {
    module.exports = { buildPdfBytes, buildPdfBytesForPages, createFlowchartPdf };
}
