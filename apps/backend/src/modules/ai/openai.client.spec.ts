import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.validation';
import {
  OpenAiClient,
  supportsInputFidelity,
  type IImageEditRequest,
  type IStructuredRequest,
} from './openai.client';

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

describe('OpenAiClient - contrato con el SDK', () => {
  const requestId = 'req_prueba';
  const responseId = 'resp_prueba';
  const okStatus = 200;
  const badRequestStatus = 400;
  const serverErrorStatus = 500;
  const requestTimeoutMs = 30;
  /** Llamada con la que el SDK comprueba si `fetch` admite `FormData`. */
  const formDataProbeUrl = 'data:,';
  const jsonHeaders = { 'content-type': 'application/json', 'x-request-id': requestId };
  const outputText = '{"color":"añil"}';
  const imageBase64 = Buffer.from('imagen').toString('base64');

  const structuredRequest: IStructuredRequest = {
    model: 'modelo-de-prueba',
    instructions: 'instrucciones',
    prompt: 'prompt',
    images: [{ base64: 'QUJD', mimeType: 'image/webp', detail: 'low' }],
    schemaName: 'prueba',
    jsonSchema: { type: 'object' },
    maxOutputTokens: 1200,
  };
  const imageRequest: IImageEditRequest = {
    model: 'gpt-image-2.5-flare',
    prompt: 'prompt',
    images: ['camisa', 'pantalón', 'zapatos'].map(garmentName => ({
      buffer: Buffer.from(garmentName),
      mimeType: 'image/webp',
      filename: `${garmentName}.webp`,
    })),
    size: '1024x1536',
    quality: 'medium',
    inputFidelity: 'high',
    outputCompression: 88,
  };
  const textUsage = {
    input_tokens: 1200,
    output_tokens: 300,
    input_tokens_details: { cached_tokens: 1000 },
  };
  const imageUsage = {
    output_tokens: 1584,
    input_tokens_details: { text_tokens: 300, image_tokens: 600 },
  };
  const completedResponse = {
    id: responseId,
    object: 'response',
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: outputText }] }],
    usage: textUsage,
  };

  /** Sustituye `fetch` por uno que responde siempre lo mismo. */
  const stubFetch = (body: string, status: number) => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockImplementation(async () => new Response(body, { headers: jsonHeaders, status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  /** Cuerpos enviados al proveedor, sin la comprobación previa del SDK. */
  const sentBodies = (fetchMock: ReturnType<typeof stubFetch>) =>
    fetchMock.mock.calls
      .filter(([url]) => String(url) !== formDataProbeUrl)
      .map(([, init]) => init?.body);
  const createClient = () =>
    new OpenAiClient(
      new ConfigService<Env, true>({
        OPENAI_API_KEY: 'clave-de-prueba',
        AI_REQUEST_TIMEOUT_MS: requestTimeoutMs,
        AI_IMAGE_REQUEST_TIMEOUT_MS: requestTimeoutMs,
      }),
    );

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('manda el esquema estricto y normaliza texto, consumo e identificador', async () => {
    const fetchMock = stubFetch(JSON.stringify(completedResponse), okStatus);

    const response = await createClient().createStructured(structuredRequest);

    expect(response).toMatchObject({
      rawText: outputText,
      usage: {
        inputTokens: textUsage.input_tokens,
        outputTokens: textUsage.output_tokens,
        cachedInputTokens: textUsage.input_tokens_details.cached_tokens,
      },
      imageCount: structuredRequest.images.length,
      providerRequestId: responseId,
    });
    expect(sentBodies(fetchMock).map(body => JSON.parse(String(body)))).toEqual([
      {
        model: structuredRequest.model,
        instructions: structuredRequest.instructions,
        max_output_tokens: structuredRequest.maxOutputTokens,
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_text', text: structuredRequest.prompt },
              { type: 'input_image', image_url: 'data:image/webp;base64,QUJD', detail: 'low' },
            ],
          },
        ],
        text: {
          format: {
            type: 'json_schema',
            name: structuredRequest.schemaName,
            schema: structuredRequest.jsonSchema,
            strict: true,
          },
        },
      },
    ]);
  });

  it('manda las fotos del render en orden, porque el prompt las cita por posición', async () => {
    const fetchMock = stubFetch(
      JSON.stringify({ data: [{ b64_json: imageBase64 }], usage: imageUsage }),
      okStatus,
    );

    const response = await createClient().editImage(imageRequest);

    expect(response).toMatchObject({
      base64: imageBase64,
      usage: {
        inputTextTokens: imageUsage.input_tokens_details.text_tokens,
        inputImageTokens: imageUsage.input_tokens_details.image_tokens,
        outputImageTokens: imageUsage.output_tokens,
      },
      imageCount: imageRequest.images.length,
      providerRequestId: requestId,
    });
    const [form] = sentBodies(fetchMock);
    if (!(form instanceof FormData)) {
      throw new Error('La edición de imagen debe viajar como multipart');
    }
    const photos = form.getAll('image[]').filter(entry => entry instanceof File);
    expect(photos.map(photo => photo.name)).toEqual(
      imageRequest.images.map(image => image.filename),
    );
    expect(await Promise.all(photos.map(photo => photo.text()))).toEqual(
      imageRequest.images.map(image => image.buffer.toString()),
    );
    expect(form.get('output_format')).toBe('webp');
    expect(form.has('input_fidelity')).toBe(false);
  });

  it.each([
    { status: badRequestStatus, providerCode: 'invalid_value', code: 'provider', retryable: false },
    {
      status: badRequestStatus,
      providerCode: 'moderation_blocked',
      code: 'refusal',
      retryable: false,
    },
    { status: 429, providerCode: 'rate_limit_exceeded', code: 'rate-limited', retryable: true },
    { status: serverErrorStatus, providerCode: 'server_error', code: 'provider', retryable: true },
  ])(
    'clasifica un $status $providerCode como $code sin que el SDK reintente por su cuenta',
    async ({ status, providerCode, code, retryable }) => {
      const fetchMock = stubFetch(
        JSON.stringify({ error: { message: 'fallo', code: providerCode } }),
        status,
      );

      await expect(createClient().createStructured(structuredRequest)).rejects.toMatchObject({
        name: 'AiProviderError',
        providerRequestId: requestId,
        code,
        retryable,
      });
      expect(sentBodies(fetchMock)).toHaveLength(1);
    },
  );

  it.each([
    {
      caseName: 'negativa del modelo',
      override: { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] },
      code: 'refusal',
    },
    { caseName: 'respuesta cortada', override: { status: 'incomplete' }, code: 'incomplete' },
    { caseName: 'salida vacía', override: { output: [] }, code: 'invalid-output' },
  ])('rechaza una respuesta 200 que no sirve: $caseName', async ({ override, code }) => {
    stubFetch(JSON.stringify({ ...completedResponse, ...override }), okStatus);

    await expect(createClient().createStructured(structuredRequest)).rejects.toMatchObject({
      name: 'AiProviderError',
      providerRequestId: responseId,
      code,
    });
  });

  it('corta por tiempo una respuesta que se atasca después de las cabeceras', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new ReadableStream(), { headers: jsonHeaders })),
    );

    await expect(createClient().createStructured(structuredRequest)).rejects.toMatchObject({
      code: 'timeout',
      retryable: true,
    });
  });

  it.each([
    { caseName: 'vacío', body: '' },
    { caseName: 'null', body: 'null' },
    { caseName: 'sin imágenes', body: '{"data":[]}' },
  ])('clasifica un 200 de imagen con cuerpo $caseName como salida inválida', async ({ body }) => {
    stubFetch(body, okStatus);

    await expect(createClient().editImage(imageRequest)).rejects.toMatchObject({
      name: 'AiProviderError',
      code: 'invalid-output',
      retryable: true,
      providerRequestId: requestId,
    });
  });
});
