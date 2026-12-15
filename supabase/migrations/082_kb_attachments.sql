-- ============================================================
-- Migration 082: Knowledge Base PDF & File Attachments
-- Allows any business (travel or non-travel) to attach PDFs /
-- brochures / price sheets to Knowledge Base documents so the
-- AI answers from the extracted text and automatically sends
-- the matching PDF on WhatsApp when a customer asks for it.
-- ============================================================

ALTER TABLE public.ai_knowledge_documents
  ADD COLUMN IF NOT EXISTS attachment_url TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS attachment_filename TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS attachment_mime TEXT DEFAULT NULL;
