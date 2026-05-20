export function loadAdminAuthConfig() {
    return {
        username: process.env.ADMIN_USERNAME ?? "admin",
        password: process.env.ADMIN_PASSWORD ?? "admin123",
        token: process.env.ADMIN_API_TOKEN ?? "dev-admin-token"
    };
}
export function requireAdminAuth(request, reply, config) {
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
    if (token !== config.token) {
        void reply.code(401).send({
            code: "UNAUTHORIZED",
            message: "Admin authentication required."
        });
        return false;
    }
    return true;
}
//# sourceMappingURL=admin-auth.js.map