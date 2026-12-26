import { Router} from "express";
import {
  createEndpoint,
  deleteEndpoint,
  listEndpoints
} from '../controllers/endpoints.controller.js'

export const endpointRouter = Router();

endpointRouter.post('/', createEndpoint);
endpointRouter.get('/', listEndpoints);
endpointRouter.delete('/:id', deleteEndpoint);