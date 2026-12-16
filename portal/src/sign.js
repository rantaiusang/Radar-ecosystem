
/*
 * RADAR SIGN — Frontend module
 * Terhubung melalui window.RadarData.
 */
(function (root) {
  'use strict';

  function adapter() {
    const D = root.RadarData;
    if (!D || D.mode !== 'supabase') {
      throw new Error('RADAR SIGN memerlukan koneksi Supabase aktif.');
    }
    return D;
  }

  const RadarSign = {
    async listDocuments(orgId) {
      return adapter().signListDocuments(orgId);
    },

    async getDocument(orgId, documentId) {
      return adapter().signGetDocument(orgId, documentId);
    },

    async getRecipients(orgId, documentId) {
      return adapter().signGetRecipients(orgId, documentId);
    },

    async getEvents(orgId, documentId) {
      return adapter().signGetEvents(orgId, documentId);
    },

    async createDocument(options) {
      return adapter().signCreateDocument(options);
    },

    async sendDocument(options) {
      return adapter().signSendDocument(options);
    },

    async signDocument(options) {
      return adapter().signDocument(options);
    },

    async finalizeDocument(options) {
      return adapter().signFinalizeDocument(options);
    },

    async getDocumentUrl(path, expiresIn) {
      return adapter().signGetDocumentUrl(path, expiresIn);
    },

    async downloadDocument(path) {
      return adapter().signDownloadDocument(path);
    }
  };

  root.RadarSign = RadarSign;
})(typeof window !== 'undefined' ? window : globalThis);
