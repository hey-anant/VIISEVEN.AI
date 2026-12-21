/**
 * Shared GitHub OAuth and Git Data API helpers used by Next.js API routes and server.js.
 */

function githubHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github.v3+json",
    "Content-Type": "application/json",
    "User-Agent": "VIISEVEN-AI-App",
  };
}

function serializeScriptValue(value) {
  return JSON.stringify(value || null).replace(/</g, "\\u003c");
}

export function buildGitHubCallbackHtml(code, error, state) {
  const safeCode = serializeScriptValue(code);
  const safeError = serializeScriptValue(error);
  const safeState = serializeScriptValue(state);
  return `<!DOCTYPE html>
<html>
<head><title>GitHub Auth</title></head>
<body style="font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #0d1117; color: white;">
  <p>Authenticating with GitHub, please wait...</p>
  <script>
    if (window.opener) {
      window.opener.postMessage({
        type: 'github-oauth-callback',
        code: ${safeCode},
        error: ${safeError},
        state: ${safeState},
      }, window.location.origin);
      window.close();
    } else {
      document.body.innerHTML = '<p>Authentication complete. You can close this window.</p>';
    }
  </script>
</body>
</html>`;
}

export async function exchangeGitHubCodeForUser(code) {
  const clientId = process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID || process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    const err = new Error("GitHub OAuth not configured on server");
    err.status = 500;
    throw err;
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
  });

  const tokenData = await tokenRes.json();
  if (tokenData.error) {
    const err = new Error(tokenData.error_description || tokenData.error);
    err.status = 400;
    throw err;
  }

  const headers = githubHeaders(tokenData.access_token);
  const userRes = await fetch("https://api.github.com/user", { headers });
  const userData = await userRes.json();

  let email = userData.email;
  if (!email) {
    const emailRes = await fetch("https://api.github.com/user/emails", { headers });
    if (emailRes.ok) {
      const emails = await emailRes.json();
      const primary = emails.find((e) => e.primary) || emails[0];
      email = primary?.email;
    }
  }

  return {
    name: userData.name || userData.login,
    email: email || `${userData.login}@github.com`,
    picture: userData.avatar_url,
    githubUsername: userData.login,
    githubAccessToken: tokenData.access_token,
  };
}

export async function pushFilesToGitHub({ repoName, files, accessToken, isPrivate, description }) {
  const headers = githubHeaders(accessToken);

  const userRes = await fetch("https://api.github.com/user", { headers });
  const user = await userRes.json();
  if (!user.login) {
    const err = new Error("Invalid or expired GitHub token. Please reconnect.");
    err.status = 401;
    throw err;
  }

  const repoFullName = `${user.login}/${repoName}`;
  const checkRepoRes = await fetch(`https://api.github.com/repos/${repoFullName}`, { headers });

  if (checkRepoRes.status === 404) {
    const createRes = await fetch("https://api.github.com/user/repos", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: repoName,
        private: !!isPrivate,
        description: description || "Created with VIISEVEN.AI",
        auto_init: true,
      }),
    });

    if (!createRes.ok && createRes.status !== 422) {
      const errData = await createRes.json();
      const err = new Error(`Failed to create repo: ${errData.message}`);
      err.status = 400;
      throw err;
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  let branch = "main";
  let baseSha = null;
  let refRes = await fetch(`https://api.github.com/repos/${repoFullName}/git/ref/heads/main`, { headers });
  if (refRes.status === 404) {
    refRes = await fetch(`https://api.github.com/repos/${repoFullName}/git/ref/heads/master`, { headers });
    branch = "master";
  }
  if (refRes.ok) {
    baseSha = (await refRes.json()).object.sha;
  } else if (refRes.status !== 404) {
    const refError = await refRes.json().catch(() => ({}));
    const err = new Error(`Failed to read branch reference: ${refError.message || refRes.statusText}`);
    err.status = refRes.status;
    throw err;
  }
  const branchWasMissing = refRes.status === 404;

  const tree = [];
  for (const [filePath, fileData] of Object.entries(files)) {
    const content = typeof fileData === "string" ? fileData : fileData?.code || "";
    const cleanPath = filePath.startsWith("/") ? filePath.slice(1) : filePath;

    const blobRes = await fetch(`https://api.github.com/repos/${repoFullName}/git/blobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ content, encoding: "utf-8" }),
    });
    if (!blobRes.ok) {
      const errorText = await blobRes.text();
      const err = new Error(
        `Failed to upload ${cleanPath}: ${errorText || blobRes.statusText}`
      );
      err.status = blobRes.status;
      throw err;
    }

    const blob = await blobRes.json();
    tree.push({ path: cleanPath, mode: "100644", type: "blob", sha: blob.sha });
  }

  if (tree.length === 0) {
    const err = new Error("No files to push");
    err.status = 400;
    throw err;
  }

  const treePayload = baseSha ? { tree, base_tree: baseSha } : { tree };
  const treeRes = await fetch(`https://api.github.com/repos/${repoFullName}/git/trees`, {
    method: "POST",
    headers,
    body: JSON.stringify(treePayload),
  });
  if (!treeRes.ok) {
    const treeError = await treeRes.json();
    const err = new Error(`Tree creation error: ${treeError.message}`);
    err.status = 400;
    throw err;
  }
  const treeData = await treeRes.json();

  const commitPayload = {
    message: "Update from VIISEVEN.AI 🚀",
    tree: treeData.sha,
    ...(baseSha ? { parents: [baseSha] } : {}),
  };
  const commitRes = await fetch(`https://api.github.com/repos/${repoFullName}/git/commits`, {
    method: "POST",
    headers,
    body: JSON.stringify(commitPayload),
  });
  if (!commitRes.ok) {
    const commitError = await commitRes.json();
    const err = new Error(`Commit creation error: ${commitError.message}`);
    err.status = 400;
    throw err;
  }
  const commitData = await commitRes.json();

  const updateRefRes = await fetch(
    `https://api.github.com/repos/${repoFullName}/git/refs/heads/${branch}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({ sha: commitData.sha, force: false }),
    }
  );

  if (!updateRefRes.ok) {
    const updateError = await updateRefRes.json().catch(() => ({}));
    if (updateRefRes.status !== 404 || !branchWasMissing) {
      const err = new Error(
        `Failed to update branch reference: ${updateError.message || updateRefRes.statusText}`
      );
      err.status = updateRefRes.status;
      throw err;
    }

    const createRefRes = await fetch(`https://api.github.com/repos/${repoFullName}/git/refs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commitData.sha }),
    });
    if (!createRefRes.ok) {
      const createError = await createRefRes.json().catch(() => ({}));
      const err = new Error(
        `Failed to create branch reference: ${createError.message || createRefRes.statusText}`
      );
      err.status = createRefRes.status;
      throw err;
    }
  }

  return {
    success: true,
    repoUrl: `https://github.com/${repoFullName}`,
    commitSha: commitData.sha,
  };
}
