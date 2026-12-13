import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from './tiktok.js';
import { validateTikTokUrl, ValidationError } from './validator.js';

test('normalizes a TikTok photo post', () => {
  const media = normalize({
    id: '123',
    title: 'Photo post',
    images: [
      'https://p16-sign.tiktokcdn.com/one.jpg',
      { url_list: ['https://p16-sign.tiktokcdn.com/two.webp'] },
    ],
  }, 'https://www.tikwm.com');

  assert.equal(media.type, 'image');
  assert.equal(media.variants.length, 2);
  assert.equal(media.variants[0].type, 'image');
  assert.equal(media.variants[0].label, 'Photo 1');
  assert.equal(media.variants[1].url, 'https://p16-sign.tiktokcdn.com/two.webp');
});

test('accepts TikTok photo URLs', () => {
  assert.equal(
    validateTikTokUrl('https://www.tiktok.com/@creator/photo/1234567890'),
    'https://www.tiktok.com/@creator/photo/1234567890'
  );
});
