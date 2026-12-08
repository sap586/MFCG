const assert = require('node:assert/strict');
const test = require('node:test');
const { buildPdfBytes, buildPdfBytesForPages } = require('../pdf-generator.js');

test('builds a one-page PDF with valid object offsets and embedded JPEG data', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildPdfBytes(jpeg, 2, 1, 150, 75);
    const tail = new TextDecoder().decode(pdf.slice(-80));
    const startXref = Number(tail.match(/startxref\n(\d+)/)[1]);
    const xref = new TextDecoder().decode(pdf.slice(startXref));
    const offsets = xref.match(/xref\n0 6\n0000000000 65535 f \n((?:\d{10} 00000 n \n){5})/)[1]
        .trim()
        .split('\n')
        .map(line => Number(line.slice(0, 10)));

    assert.equal(new TextDecoder().decode(pdf.slice(0, 8)), '%PDF-1.4');
    assert.equal(offsets.length, 5);
    offsets.forEach((offset, index) => {
        assert.ok(new TextDecoder().decode(pdf.slice(offset, offset + 12)).startsWith(`${index + 1} 0 obj`));
    });
    assert.ok(pdf.some((byte, index) => byte === jpeg[0]
        && jpeg.every((value, jpegIndex) => pdf[index + jpegIndex] === value)));
    assert.match(xref, /\/Root 1 0 R/);
});

test('rejects invalid PDF dimensions', () => {
    assert.throws(
        () => buildPdfBytes(new Uint8Array([1]), 0, 1, 100, 100),
        /dimensions are invalid/
    );
});

test('builds a multi-page PDF with valid page references and object offsets', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildPdfBytesForPages([
        { jpegBytes: jpeg, imageWidth: 2, imageHeight: 1, pageWidth: 2, pageHeight: 1 },
        { jpegBytes: jpeg, imageWidth: 2, imageHeight: 1, pageWidth: 2, pageHeight: 1 }
    ]);
    const text = new TextDecoder().decode(pdf);
    const tail = new TextDecoder().decode(pdf.slice(-160));
    const startXref = Number(tail.match(/startxref\n(\d+)/)[1]);
    const xref = new TextDecoder().decode(pdf.slice(startXref));
    const offsets = xref.match(/xref\n0 9\n0000000000 65535 f \n((?:\d{10} 00000 n \n){8})/)[1]
        .trim()
        .split('\n')
        .map(line => Number(line.slice(0, 10)));

    assert.match(text, /\/Count 2/);
    assert.match(text, /\/Kids \[3 0 R 6 0 R\]/);
    assert.equal((text.match(/\/Type \/Page\b/g) || []).length, 2);
    assert.equal(offsets.length, 8);
    offsets.forEach((offset, index) => {
        assert.ok(new TextDecoder().decode(pdf.slice(offset, offset + 12)).startsWith(`${index + 1} 0 obj`));
    });
});
