# SignalCiteNord Chatbot

Citizen chatbot (Darija, Arabic, French, English) built with **n8n** and the **NVIDIA Nemotron** model (NVIDIA API). It saves reports and checks their status through the project's FastAPI backend.

## Before you start

- Docker Desktop is open and running
- A free NVIDIA API key from https://build.nvidia.com (preferably:nemotron-3-nano-omni-30b-a3b-reasoning)

- The FastAPI backend is running on `http://localhost:8000`

## Setup

Open PowerShell in the project root and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\datathon-chatbot\setup.ps1
```

1. The first run creates `datathon-chatbot\.env` and stops.
2. Open that file, paste your key after `NVIDIA_API_KEY=`, and save.
3. Run the same command again and wait for `Done.` (first time: about 5 minutes).
4. Open http://localhost:5678, create an account (any email and password), and skip the extra screens.

## Connect the website

Put this line in the project's `.env`, then run `npm run dev`:

```
VITE_N8N_CHAT_URL=http://localhost:5678/webhook/1a939fef-1a34-47f2-9afd-f106709be2f7/chat
```
