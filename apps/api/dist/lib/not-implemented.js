export function notImplemented(reply, feature, nextStep) {
    return reply.code(501).send({
        code: "NOT_IMPLEMENTED",
        feature,
        nextStep
    });
}
//# sourceMappingURL=not-implemented.js.map