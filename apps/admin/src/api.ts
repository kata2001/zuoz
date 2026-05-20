const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000/api";

export async function adminRequest<T>(
  path: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  const hasBody = init?.body !== undefined && init?.body !== null;

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(hasBody ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {})
    }
  });

  const data = (await response.json()) as T & {
    code?: string;
    message?: string;
  };

  if (!response.ok) {
    throw new Error(data.message ?? data.code ?? "API_ERROR");
  }

  return data;
}

export async function login(username: string, password: string) {
  const response = await fetch(`${API_BASE_URL}/admin/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ username, password })
  });

  const data = (await response.json()) as {
    token?: string;
    username?: string;
    code?: string;
  };

  if (!response.ok || !data.token) {
    throw new Error(data.code ?? "LOGIN_FAILED");
  }

  return data;
}

export async function uploadPlanIcon(token: string, file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Only PNG, JPG, and WEBP icons are allowed.");
  }

  if (file.size > 2 * 1024 * 1024) {
    throw new Error("Plan icon must be 2MB or smaller.");
  }

  return adminRequest<{ ok: true; filename: string; iconUrl: string }>(
    "/admin/uploads/plan-icon",
    token,
    {
      method: "POST",
      body: JSON.stringify({
        filename: file.name,
        contentType: file.type,
        dataBase64: await readFileAsBase64(file)
      })
    }
  );
}

async function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Could not read icon file."));
        return;
      }

      const commaIndex = reader.result.indexOf(",");
      resolve(commaIndex >= 0 ? reader.result.slice(commaIndex + 1) : reader.result);
    };

    reader.onerror = () => {
      reject(new Error("Could not read icon file."));
    };

    reader.readAsDataURL(file);
  });
}
