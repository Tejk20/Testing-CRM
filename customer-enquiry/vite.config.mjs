export default {
  server: {
    proxy: {
      '/api/v1/public/enquiries/': 'http://127.0.0.1:8012',
    },
  },
}
