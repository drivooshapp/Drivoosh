import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFHexString, PDFName, PDFOperator, PDFOperatorNames } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import bidiFactory from 'bidi-js';

const bidi = bidiFactory();
const graphemes = new Intl.Segmenter('he', { granularity: 'grapheme' });
const rtl = text => bidi.getReorderedString(text, bidi.getEmbeddingLevels(text, 'rtl'));

export async function buildGoalPdf(student, header, progress) {
    const document = await PDFDocument.create();
    document.registerFontkit(fontkit);
    const font = await document.embedFont(await readFile(new URL('../assets/DejaVuSans.ttf', import.meta.url)), { subset: true });
    let page;
    let y = 0;
    function draw(text, size = 11) {
        if (y < 55) {
            page = document.addPage([595, 842]);
            y = 788;
        }
        // Keep lines within the printable width before applying bidi reordering.
        const words = String(text).split(/\s+/);
        let line = '';
        const flush = () => {
            if (!line) return;
            if (y < 55) {
                page = document.addPage([595, 842]);
                y = 788;
            }
            const visual = rtl(line);
            const marked = document.context.obj({ ActualText: PDFHexString.fromText(line) });
            page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [PDFName.of('Span'), marked]));
            // Fontkit infers direction for whole strings. Position the already reordered glyph clusters explicitly.
            const glyphs = [...graphemes.segment(visual)].map(({ segment }) => ({
                segment, width: font.widthOfTextAtSize(segment, size)
            }));
            let x = 545 - glyphs.reduce((width, glyph) => width + glyph.width, 0);
            for (const glyph of glyphs) {
                if (glyph.segment.trim()) page.drawText(glyph.segment, { x, y, font, size });
                x += glyph.width;
            }
            page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
            y -= size + 9;
        };
        for (const word of words) {
            const next = line ? `${line} ${word}` : word;
            if (line && font.widthOfTextAtSize(next, size) > 495) {
                flush();
                line = word;
            } else line = next;
        }
        flush();
    }

    draw('Drivoosh — מצב מטרות הנהיגה', 16);
    draw(`תלמיד: ${student.firstName} ${student.lastName}`);
    if (header.schoolNameAndNum) draw(`בית ספר: ${header.schoolNameAndNum}`);
    if (header.teacherVehicleNum) draw(`רכב המורה: ${header.teacherVehicleNum}`);
    if (header.licenseGrade) draw(`דרגת רישיון: ${header.licenseGrade}`);
    if (header.totalLessonsCount != null) draw(`שיעורים אצל המורה: ${header.totalLessonsCount}`);
    if (header.totalLessonsOtherTutor != null) draw(`שיעורים אצל מורים קודמים: ${header.totalLessonsOtherTutor}`);
    if (header.isTutorApproved) draw('אישור המורה נשמר');
    draw('מטרות משרד התחבורה', 14);
    const ordered = progress.filter(goal => goal.goalDetails).sort((a, b) =>
        a.goalDetails.stage.localeCompare(b.goalDetails.stage) ||
        a.goalDetails.chapter.localeCompare(b.goalDetails.chapter, 'he') ||
        a.goalDetails.goalNumber - b.goalDetails.goalNumber
    );
    let chapterKey;
    for (const goal of ordered) {
        const { stage, chapter, goalNumber, title } = goal.goalDetails;
        const key = `${stage} ${chapter}`;
        if (key !== chapterKey) {
            draw(key, 12);
            chapterKey = key;
        }
        draw(`${stage} ${goalNumber} — ${goal.isChecked ? 'בוצע' : 'טרם בוצע'} — ${title}`);
    }
    return document.save();
}
