import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '@/lib/auth';
import { assertSameOrigin } from '@/lib/auth-guard';
import { decrypt } from '@/lib/crypto';
import { prisma } from '@/lib/prisma';
import { appConfigService } from '@/server/app-config/app-config.service';
import { isChatModel, listOpenAICatalog, OpenAIInputError, OpenAIProvider } from '@/server/ai/openai.provider';

const payload=z.object({
  scope:z.enum(['personal','global']),
  apiKey:z.string().trim().max(1024).optional(),
  testModel:z.string().trim().min(1).max(200).optional(),
});
export async function POST(req: Request){
  const fail=(error:string,status=400)=>NextResponse.json({error},{status});
  try {
    assertSameOrigin(req);
    const parsed=payload.safeParse(await req.json());
    if(!parsed.success)return fail('请检查模型参数。');
    const {scope,apiKey,testModel}=parsed.data;
    let key=apiKey;
    if(scope==='global'){
      await requireAdmin();
      if(!key){
        const encrypted=(await appConfigService.getConfig()).globalOpenaiApiKeyEncrypted;
        if(encrypted) key=decrypt(encrypted);
      }
    }else{
      const user=await requireAuth();
      if(!user.workspaceId||!(await appConfigService.getUserAIAccess(user.email)).canManageOwnAiSettings)
        return fail('没有个人 AI 设置权限。',403);
      if(!key){
        const config=await prisma.aIProviderConfig.findUnique({
          where:{workspaceId_providerKey:{workspaceId:user.workspaceId,providerKey:'openai'}},
          select:{encryptedApiKey:true},
        });
        if(config)key=decrypt(config.encryptedApiKey);
      }
    }
    if(!key)return fail('请填写 OpenAI API Key。');
    const catalog=await listOpenAICatalog(key,req.signal);
    const models=catalog.filter(isChatModel);
    if(testModel){
      if(!models.includes(testModel))return fail('请重新选择模型。');
      const test=await new OpenAIProvider({model:testModel,apiKey:key,timeoutMs:30000,maxTokens:256,retryCount:0,temperature:0.3}).testConnection();
      return NextResponse.json(test,{status:test.success?200:400});
    }
    return NextResponse.json({models,otherModels:catalog.filter(id=>!isChatModel(id))},{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    if(error instanceof OpenAIInputError)return fail(error.message);
    return fail('请检查登录状态和 AI 设置权限。',403);
  }
}
