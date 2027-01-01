export function createCodeLogin(client) {
  let challenge, generation=0;
  function cancel() { generation++; challenge=null; }
  async function request(body) {
    const {data,error}=await client.functions.invoke('email-login',{body});
    if (error || !data) throw Error('Sign-in unavailable. Please try again later.');
    return data;
  }
  return {
    cancel,
    async start(email,password) {
      cancel();
      const current=generation;
      const data=await request({email,password});
      if (generation!==current) return false;
      if (!data.challenge) throw Error('Check your email and password or try again in a minute.');
      challenge=data.challenge;
      return true;
    },
    async finish(code) {
      if (!challenge) throw Error('Go back and sign in again.');
      if (!/^\d{6}$/.test(code)) throw Error('Enter the six digits from your email.');
      const current=generation;
      const data=await request({challenge,code});
      if (generation!==current) return null;
      if (!data.access_token || !data.refresh_token) throw Error('Invalid or expired code. Try again or use Back.');
      cancel();
      const result=await client.auth.setSession(data);
      if (result.error || !result.data.session) throw Error('Go back and sign in again.');
      return result.data.session;
    }
  };
}
