type MailConfig = {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    from: string;
    requireTls: boolean;
    ignoreTls: boolean;
};
type PasswordResetMailInput = {
    to: string;
    loginName: string;
    resetUrl: string;
    expiresAt: Date;
};
export declare function loadMailConfig(): MailConfig | null;
export declare function isMailConfigured(): boolean;
export declare function sendPasswordResetMail(input: PasswordResetMailInput): Promise<import("nodemailer/lib/smtp-transport/index.js").SentMessageInfo>;
export declare function sendMail(input: {
    to: string;
    subject: string;
    text: string;
    html?: string;
}): Promise<import("nodemailer/lib/smtp-transport/index.js").SentMessageInfo>;
export {};
//# sourceMappingURL=mail.d.ts.map