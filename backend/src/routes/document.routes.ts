import { Router } from 'express';
import * as docController from '../controllers/document.controller.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createDocumentSchema,
  updateDocumentSchema,
  documentIdParamSchema,
  addCollaboratorSchema,
  collaboratorParamSchema,
  requestIdParamSchema,
  respondCollabRequestSchema,
} from '../schemas/document.js';

const router = Router();

// Global auth enforcement across all document endpoints
router.use(requireAuth);

router.get('/', docController.list);

router.post(
  '/',
  validate({ body: createDocumentSchema }),
  docController.create
);

// Collaboration requests (must be registered before /:id)
router.get('/requests/all', docController.listUserRequests);

router.post(
  '/requests/:requestId/respond',
  validate({ params: requestIdParamSchema, body: respondCollabRequestSchema }),
  docController.respondToRequest
);

router.get(
  '/:id',
  validate({ params: documentIdParamSchema }),
  docController.get
);

router.get(
  '/:id/access-status',
  validate({ params: documentIdParamSchema }),
  docController.accessStatus
);

router.post(
  '/:id/join-request',
  validate({ params: documentIdParamSchema }),
  docController.requestJoin
);

router.get(
  '/:id/requests',
  validate({ params: documentIdParamSchema }),
  docController.listDocumentRequests
);

router.patch(
  '/:id',
  validate({ params: documentIdParamSchema, body: updateDocumentSchema }),
  docController.updateTitle
);

router.delete(
  '/:id',
  validate({ params: documentIdParamSchema }),
  docController.deleteDoc
);

router.post(
  '/:id/collaborators',
  validate({ params: documentIdParamSchema, body: addCollaboratorSchema }),
  docController.addCollaborator
);

router.delete(
  '/:id/collaborators/:userId',
  validate({ params: collaboratorParamSchema }),
  docController.removeCollaborator
);

export default router;
