import { describe, expect, it } from 'vitest';

import { findTags, isTagQuery } from '../src/index.js';

const tagsIn = (text: string): string[] => findTags(text).map((t) => t.tag);

describe('findTags', () => {
  it('finds a tag at the start of the text, mid-line and after an opening mark', () => {
    expect(tagsIn('#start of line')).toEqual(['#start']);
    expect(tagsIn('some #mid text')).toEqual(['#mid']);
    expect(tagsIn('see (#paren) and "#quoted" and [#bracket]')).toEqual(['#paren', '#quoted', '#bracket']);
    expect(tagsIn('a,#comma and **#bold**')).toEqual(['#comma', '#bold']);
  });

  it('reports offsets into the text', () => {
    expect(findTags('ab #cd')).toEqual([{ start: 3, end: 6, tag: '#cd' }]);
  });

  it('allows letters, digits, underscore and hyphen, and keeps the casing as written', () => {
    expect(tagsIn('#Work_2-day')).toEqual(['#Work_2-day']);
    expect(tagsIn('#_private')).toEqual(['#_private']);
    expect(tagsIn('#2024q1')).toEqual(['#2024q1']);
  });

  it('accepts any Unicode letter', () => {
    expect(tagsIn('#café #日本語 #Привет #ελληνικά #हिन्दी')).toEqual(['#café', '#日本語', '#Привет', '#ελληνικά', '#हिन्दी']);
  });

  it('is not a tag right after a word character', () => {
    expect(tagsIn('abc#def')).toEqual([]);
    expect(tagsIn('a1#def')).toEqual([]);
    expect(tagsIn('é#def')).toEqual([]);
    expect(tagsIn('_#def')).toEqual([]);
  });

  it('is not a tag in a URL fragment, a path, a query or an entity', () => {
    expect(tagsIn('https://example.com/page#section')).toEqual([]);
    expect(tagsIn('https://example.com/#section')).toEqual([]);
    expect(tagsIn('a=#abc')).toEqual([]);
    expect(tagsIn('&#x27;')).toEqual([]);
  });

  it('is not a tag after another # or a backslash', () => {
    expect(tagsIn('##tag')).toEqual([]);
    expect(tagsIn("a" + String.fromCharCode(92) + "#tag")).toEqual([]);
    expect(tagsIn(String.fromCharCode(92) + "#tag")).toEqual([]);
  });

  it('needs a letter or an underscore, so numbers and number-like runs are not tags', () => {
    expect(tagsIn('#1 #123 #2024-01-05 #1-2')).toEqual([]);
    expect(tagsIn('#1_2')).toEqual(['#1_2']);
  });

  it('leaves trailing hyphens, underscores and punctuation off the tag', () => {
    expect(tagsIn('#work-')).toEqual(['#work']);
    expect(tagsIn('#work_')).toEqual(['#work']);
    expect(tagsIn('#work--__')).toEqual(['#work']);
    expect(tagsIn('Done: #work. Next #play, #rest! (#end) #q?')).toEqual(['#work', '#play', '#rest', '#end', '#q']);
    expect(tagsIn("#work's")).toEqual(['#work']);
  });

  it('is not a tag when nothing is left once trailing marks come off', () => {
    expect(tagsIn('#- #_ #--')).toEqual([]);
    expect(tagsIn('# #')).toEqual([]);
    expect(tagsIn('# Title')).toEqual([]);
  });

  it('does not start a second tag at a # inside a run', () => {
    expect(tagsIn('#one#two')).toEqual(['#one']);
  });
});

describe('findTags with numbers as tags', () => {
  const numbered = (text: string): string[] => findTags(text, { numbers: true }).map((t) => t.tag);

  it('takes a run of only digits as a tag', () => {
    expect(numbered('year #2026 and #1 and #12-3')).toEqual(['#2026', '#1', '#12-3']);
    expect(tagsIn('year #2026 and #1 and #12-3')).toEqual([]);
  });

  it('keeps every other rule', () => {
    expect(numbered('abc#2026 https://x.com/#2026 ##2026 #- #_ #-')).toEqual([]);
    expect(numbered('(#2026), #2026. #2026-')).toEqual(['#2026', '#2026', '#2026']);
  });

  it('gives the same result as the default for tags with letters', () => {
    expect(numbered('#work #Работа #_x')).toEqual(tagsIn('#work #Работа #_x'));
  });
});
