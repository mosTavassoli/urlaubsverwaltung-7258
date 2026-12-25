FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /runner
RUN npm init -y >/dev/null && npm install --no-audit --no-fund playwright@1.66.1 pg@8.23.1
COPY *.mjs ./
CMD ["node", "run.mjs"]
