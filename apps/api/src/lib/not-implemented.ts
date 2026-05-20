import type { FastifyReply } from "fastify";

export function notImplemented(reply: FastifyReply, feature: string, nextStep: string) {
  return reply.code(501).send({
    code: "NOT_IMPLEMENTED",
    feature,
    nextStep
  });
}

