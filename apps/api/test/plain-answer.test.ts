import { describe, expect, it } from 'vitest';
import { toPlainAnswer } from '../src/lib/plain-text';

describe('toPlainAnswer', () => {
  it('turns a JSON object answer into readable text', () => {
    expect(toPlainAnswer('{ "postIdea": "Осенний латте: снимите короткое видео." }')).toBe('Осенний латте: снимите короткое видео.');
  });

  it('joins several fields and lists with blank lines', () => {
    const raw = '{"idea":"Идея поста","steps":["Шаг 1","Шаг 2"]}';
    expect(toPlainAnswer(raw)).toBe('Идея поста\n\nШаг 1\n\nШаг 2');
  });

  it('keeps normal text unchanged, even with braces inside', () => {
    expect(toPlainAnswer('Сделайте пост про {акцию} и добавьте фото.')).toBe('Сделайте пост про {акцию} и добавьте фото.');
    expect(toPlainAnswer('Обычный ответ в две строки.\n\nВторой абзац.')).toBe('Обычный ответ в две строки.\n\nВторой абзац.');
  });

  it('keeps text that only looks like broken JSON', () => {
    expect(toPlainAnswer('{ это не JSON, а текст')).toBe('{ это не JSON, а текст');
  });
});
