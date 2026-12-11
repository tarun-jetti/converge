import { Server } from '@hocuspocus/server';
import { Redis as HocuspocusRedis } from '@hocuspocus/extension-redis';
import RedisClient from 'ioredis';
import * as Y from 'yjs';
import { prisma } from './lib/prisma.js';
import { verifyToken } from './lib/auth.js';

export interface CollabContext {
  userId: string;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
}

function buildExtensions() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.log('[Hocuspocus] REDIS_URL not set — running single-instance without Redis pub/sub');
    return [];
  }

  console.log('[Hocuspocus] Upstash Redis pub/sub extension enabled');
  return [
    new HocuspocusRedis({
      createClient: () => {
        const client = new RedisClient(redisUrl, {
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
        });
        client.on('error', (err) => {
          console.error('[Hocuspocus Redis] Error:', err.message);
        });
        return client;
      },
    }),
  ];
}

export function createHocuspocusServer(port?: number) {
  return new Server<CollabContext>({
    name: 'converge-collab',
    port: port ?? (Number(process.env.HOCUSPOCUS_PORT) || 4001),
    address: '0.0.0.0',
    debounce: 2000,
    maxDebounce: 10000,
    extensions: buildExtensions(),

    /**
     * 1. AUTHENTICATION & ACCESS CONTROL
     * Runs once when a client opens a WebSocket connection for `documentName` (the Document UUID).
     * Throw an Error to reject unauthorized connections.
     * Return an object (stored on `data.context` for all later hooks).
     */
    async onAuthenticate({ token, documentName }) {
      if (!token) {
        throw new Error('Unauthorized');
      }
      const payload = verifyToken(token);
      if (!payload) {
        throw new Error('Unauthorized');
      }
      const doc = await prisma.document.findUnique({
        where: { id: documentName },
        select: {
          ownerId: true,
          collaborators: { select: { id: true } },
        },
      });

      if (!doc) {
        throw new Error('Document not found');
      }

      

      const isOwner = doc.ownerId === payload.userId;
      const isCollaborator = doc.collaborators.some((collab) => collab.id === payload.userId);

      if (!isOwner && !isCollaborator) {
        throw new Error('Access denied');
      }

      return {
        userId: payload.userId,
        email: payload.email ?? null,
        phone: payload.phone ?? null,
      };
    },
      

    

    /**
     * 2. LOAD INITIAL YJS STATE FROM POSTGRESQL
     * Runs when the first client opens a document not currently in Hocuspocus memory.
     */
    async onLoadDocument({ document, documentName }) {
      const ydocData = await prisma.document.findUnique({ where: { id: documentName }, select: { ydocData: true } });
      if (ydocData?.ydocData) {
        Y.applyUpdate(document, new Uint8Array(ydocData.ydocData));
      }
    },

    /**
     * 3. PERSIST YJS STATE TO POSTGRESQL (DEBOUNCED)
     * Runs after edits settle (`debounce` / `maxDebounce` above) or when the last client disconnects.
     */
    async onStoreDocument({ document, documentName }) {
      const state = Y.encodeStateAsUpdate(document);
      await prisma.document.update({
        where: { id: documentName },
        data: { ydocData: Buffer.from(state) },
      });
    
     
    },

    async onStateless({ payload, connection }) {
      if (typeof payload === 'string' && payload.startsWith('ping:')) {
        connection.sendStateless(`pong:${payload.slice(5)}`);
      }
    },

    async onConnect({ documentName }) {
      console.log(`[Hocuspocus] Client connecting to room: ${documentName}`);
    },

    async onDisconnect({ documentName, clientsCount }) {
      console.log(`[Hocuspocus] Client disconnected from ${documentName} (remaining: ${clientsCount})`);
    },
  });
}
