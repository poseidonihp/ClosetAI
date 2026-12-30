import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.validation';
import { OpenAiClient, supportsInputFidelity, type IStructuredRequest } from './openai.client';

/**
 * Mandar `input_fidelity` a un modelo que no lo acepta devuelve un 400 y tira el
 * render entero, así que la tabla decide si el parámetro viaja o no.
 */

describe('supportsInputFidelity', () => {
  it('lo acepta en los modelos que sí lo admiten', () => {
    expect(supportsInputFidelity('gpt-image-1')).toBe(true);
    expect(supportsInputFidelity('gpt-image-1.5')).toBe(true);
  });

  it('lo omite en gpt-image-2, que procesa la entrada en alta fidelidad y lo rechaza', () => {
    expect(supportsInputFidelity('gpt-image-2')).toBe(false);
    expect(supportsInputFidelity('gpt-image-2-2026-04-21')).toBe(false);
  });

  it('lo omite en los mini, que devuelven error si se manda', () => {
    expect(supportsInputFidelity('gpt-image-1-mini')).toBe(false);
  });

  it('lo omite en un modelo desconocido: perder fidelidad es preferible a un 400', () => {
    expect(supportsInputFidelity('modelo-que-no-existe')).toBe(false);
  });
});

describe('OpenAiClient - fallo de conexión', () => {
  const certificateErrorCode = 'SELF_SIGNED_CERT_IN_CHAIN';
  const request: IStructuredRequest = {
    model: 'modelo-de-prueba',
    instructions: 'instrucciones',
    prompt: 'prompt',
    images: [],
    schemaName: 'prueba',
    jsonSchema: {},
    maxOutputTokens: 1,
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('conserva la causa de red, que el SDK resume en «Connection error»', async () => {
    const certificateError = Object.assign(new Error('self-signed certificate'), {
      code: certificateErrorCode,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('fetch failed', { cause: certificateError })),
    );
    const client = new OpenAiClient(
      new ConfigService<Env, true>({ OPENAI_API_KEY: 'clave-de-prueba' }),
    );

    await expect(client.createStructured(request)).rejects.toMatchObject({
      code: 'provider',
      retryable: true,
      detail: expect.stringContaining(certificateErrorCode),
    });
  });
});
