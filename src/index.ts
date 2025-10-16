#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
  CallToolResult
} from '@modelcontextprotocol/sdk/types.js';
import axios from 'axios';

interface SPARQLParam {
  name: string;
  description: string;
  default: string;
  example: string;
}

interface SPARQLet {
  id: string;
  title: string;
  src: string;
  params: SPARQLParam[];
  'api-path': string;
}

// SPARQLet definitions loaded from your JSON file
const sparqlets: SPARQLet[] = [
  {
    id: "backend_compound_chebi_classification_chebi",
    title: "ChEBI classification での分類",
    src: "# ChEBI classification での分類\n\n- backend SPARQLet\n  - ChEBI: application type, biological role, chemical role\n\n## Parameters\n\n* `root`\n  * default: 33232\n  * example: 33232 (Application type), 24432 (Biological role), 51086 (Chemical role)",
    params: [{
      name: "root",
      description: "",
      default: "33232",
      example: "33232 (Application type), 24432 (Biological role), 51086 (Chemical role)"
    }],
    "api-path": "/human/sparqlist/api/backend_compound_chebi_classification_chebi"
  },
  {
    id: "backend_compound_drug_development_phase_chembl",
    title: "ChEMBLを薬の開発フェーズで分類する",
    src: "# ChEMBLを薬の開発フェーズで分類する\n\n## Parameters\n* `i` (The last digit of CHEMBL IDs: 0..9)",
    params: [{
      name: "i",
      description: "(The last digit of CHEMBL IDs: 0..9)",
      default: "",
      example: ""
    }],
    "api-path": "/human/sparqlist/api/backend_compound_drug_development_phase_chembl"
  },
  {
    id: "backend_gene_expression_level_refex",
    title: "RefEx organ specific expression based on ROKU flag",
    src: "# RefEx organ specific expression based on ROKU flag\n\n- backend SPARQLet\n\n## Parameters\n\n* `negatively` (低発現)\n  * example: 1",
    params: [{
      name: "negatively",
      description: "(低発現)",
      default: "",
      example: "1"
    }],
    "api-path": "/human/sparqlist/api/backend_gene_expression_level_refex"
  },
  {
    id: "backend_gene_go_ncbigene",
    title: "NCBI Gene GO classification",
    src: "# NCBI Gene GO classification\n\n- backend SPARQLet\n\n## Parameters\n\n* `root` (type: GO) (Req.)\n  * default: GO_0005575\n  * example: GO_0008150 (biological process), GO_0005575 (cellular component), GO_0003674 (molecular function)",
    params: [{
      name: "root",
      description: "(type: GO) (Req.)",
      default: "GO_0005575",
      example: "GO_0008150 (biological process), GO_0005575 (cellular component), GO_0003674 (molecular function)"
    }],
    "api-path": "/human/sparqlist/api/backend_gene_go_ncbigene"
  },
  {
    id: "backend_gene_transcription_factors_chip_atlas",
    title: "Target genes of TFs in ChIP-Atlas",
    src: "# Target genes of TFs in ChIP-Atlas\n\nInput a ENSG ID of a TF and output a list of ENSG IDs of downstream genes\n\n## Parameters\n* `tfId` (type: ensembl gene ID (TF))\n  * example: ENSG00000275700,ENSG00000101544,ENSG00000048052",
    params: [{
      name: "tfId",
      description: "(type: ensembl gene ID (TF))",
      default: "",
      example: "ENSG00000275700,ENSG00000101544,ENSG00000048052"
    }],
    "api-path": "/human/sparqlist/api/backend_gene_transcription_factors_chip_atlas"
  }
];

const BASE_URL = 'https://togodx.dbcls.jp'; // SPARQLet API base URL

class SPARQLetServer {
  private server: Server;

  constructor() {
    this.server = new Server(
      {
        name: 'sparqlet-server',
        version: '0.1.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupToolHandlers();
  }

  private setupToolHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: sparqlets.map((sparqlet): Tool => ({
          name: sparqlet.id,
          description: `${sparqlet.title}\n\n${this.getParameterDescription(sparqlet)}`,
          inputSchema: {
            type: 'object',
            properties: this.buildParameterSchema(sparqlet.params),
            required: sparqlet.params.filter(p => p.description.includes('(Req.)')).map(p => p.name)
          }
        }))
      };
    });

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      const sparqlet = sparqlets.find(s => s.id === name);
      if (!sparqlet) {
        throw new Error(`Unknown tool: ${name}`);
      }

      try {
        const result = await this.callSPARQLet(sparqlet, args || {});
        
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2)
            }
          ]
        };
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `Error calling ${name}: ${error instanceof Error ? error.message : String(error)}`
            }
          ],
          isError: true
        };
      }
    });
  }

  private getParameterDescription(sparqlet: SPARQLet): string {
    if (sparqlet.params.length === 0) return '';
    
    const paramDescs = sparqlet.params.map(param => {
      let desc = `- ${param.name}`;
      if (param.description) desc += `: ${param.description}`;
      if (param.default) desc += ` (default: ${param.default})`;
      if (param.example) desc += ` (example: ${param.example})`;
      return desc;
    });
    
    return `Parameters:\n${paramDescs.join('\n')}`;
  }

  private buildParameterSchema(params: SPARQLParam[]) {
    const properties: Record<string, any> = {};
    
    for (const param of params) {
      properties[param.name] = {
        type: 'string',
        description: param.description || param.name,
        ...(param.default && { default: param.default })
      };
      
      if (param.example) {
        properties[param.name].examples = [param.example];
      }
    }
    
    return properties;
  }

  private async callSPARQLet(sparqlet: SPARQLet, args: Record<string, any>): Promise<any> {
    // Build query parameters
    const params = new URLSearchParams();
    
    // Set default values for parameters
    for (const param of sparqlet.params) {
      const value = args[param.name] || param.default;
      if (value) {
        params.append(param.name, value);
      }
    }

    const url = `${BASE_URL}${sparqlet["api-path"]}?${params.toString()}`;
    
    try {
      const response = await axios.get(url, {
        timeout: 30000, // 30 second timeout
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'SPARQLet-MCP-Server/0.1.0'
        }
      });
      
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        throw new Error(`HTTP ${error.response?.status}: ${error.response?.statusText || error.message}`);
      }
      throw error;
    }
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('SPARQLet MCP server running on stdio');
  }
}

const server = new SPARQLetServer();
server.run().catch(console.error);