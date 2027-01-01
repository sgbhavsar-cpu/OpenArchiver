# Running under a sub-folder

Example: the archive at `https://mail.example.com/mailarchive`.

## 1. Settings in `.env`

```
APP_URL=https://mail.example.com/mailarchive
ORIGIN=https://mail.example.com
```

`ORIGIN` has no sub-folder.

## 2. Build and start

```
cp docker-compose.subfolder.example.yml docker-compose.override.yml
docker compose up -d --build
```

The sub-folder is set by `BASE_PATH` in that file and is fixed into the image when it is built.

## 3. Reverse proxy (nginx)

Keep the sub-folder in the address passed on: do not strip it.

```nginx
# In the http block: limit sign-in attempts only.
map $uri $mailarchive_auth_key {
    default "";
    ~^/mailarchive/api/v1/auth/(login|setup|mfa/) $binary_remote_addr;
}
limit_req_zone $mailarchive_auth_key zone=mailarchive_auth:1m rate=20r/m;

# In the HTTPS server block.
location /mailarchive {
    limit_req            zone=mailarchive_auth burst=10 nodelay;
    limit_req_status     429;
    proxy_pass           http://127.0.0.1:3000;
    proxy_http_version   1.1;
    proxy_set_header     Host $http_host;
    proxy_set_header     X-Real-IP $remote_addr;
    proxy_set_header     X-Forwarded-For $remote_addr;
    proxy_set_header     X-Forwarded-Proto $scheme;
    client_max_body_size 100M;
    proxy_buffer_size    16k;
    proxy_buffers        8 16k;
    proxy_read_timeout   300s;
}
```

If nginx runs in its own container, `127.0.0.1` is that container. Put nginx and `open-archiver`
on a shared Docker network and use `http://open-archiver:3000` instead.
